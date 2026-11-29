// SPDX-License-Identifier: GPL-3.0-or-later
//! The import of a received upload (docs/uploads.md, "Pipeline"): GDAL into
//! the staging schema, then one transaction publishes the layer, the source
//! and its view. Any failure drops the staged table; the file is removed
//! when the upload ends.

use serde_json::{Value, json};
use sqlx::PgPool;

use super::gdal::{self, Kind, RunError};
use super::{Uploads, ids, store};

/// Why an import failed: a code and GDAL's text when it has one.
#[derive(Debug)]
struct Failure {
    code: &'static str,
    detail: Option<String>,
}

impl Failure {
    fn code(code: &'static str) -> Self {
        Self { code, detail: None }
    }
    fn gdal(e: RunError) -> Self {
        match e {
            RunError::Timeout => Self::code("timeout"),
            RunError::Failed(text) => Self {
                code: "conversion",
                detail: Some(text),
            },
        }
    }
    fn json(&self) -> Value {
        match &self.detail {
            Some(d) => json!({ "code": self.code, "detail": d }),
            None => json!({ "code": self.code }),
        }
    }
}

/// What a published upload made.
struct Made {
    source: String,
    view: Option<String>,
}

/// Runs the import of upload `id` (queued), to its end.
pub(super) async fn run(db: PgPool, uploads: Uploads, id: String) {
    let Ok(_permit) = uploads.imports.clone().acquire_owned().await else {
        return;
    };
    match store::start(&db, &id).await {
        Ok(true) => {}
        Ok(false) => return,
        Err(e) => {
            tracing::error!(error = %e, "upload: start");
            return;
        }
    }
    let upload = match store::by_id(&db, &id).await {
        Ok(Some(u)) => u,
        Ok(None) => return,
        Err(e) => {
            tracing::error!(error = %e, "upload: read");
            return;
        }
    };
    let mut messages: Vec<Value> = Vec::new();
    let source_id = ids::source_id();
    let result = match source_id {
        Ok(ref sid) => import(&db, &uploads, &upload, sid, &mut messages).await,
        Err(_) => Err(Failure::code("internal")),
    };
    let messages = Value::Array(messages);
    let ended = match result {
        Ok(made) => store::done(&db, &id, &made.source, made.view.as_deref(), &messages).await,
        Err(f) => {
            if let Ok(sid) = &source_id
                && let Err(e) = sqlx::query!("select mapx_upload_discard($1)", sid)
                    .execute(&db)
                    .await
            {
                tracing::error!(error = %e, "upload: discard staged table");
            }
            store::failed(&db, &id, &f.json(), &messages).await
        }
    };
    if let Err(e) = ended {
        tracing::error!(error = %e, "upload: end");
    }
    uploads.remove_file(&upload.id, &upload.filename).await;
}

async fn import(
    db: &PgPool,
    uploads: &Uploads,
    upload: &store::Upload,
    source_id: &str,
    messages: &mut Vec<Value>,
) -> Result<Made, Failure> {
    let ext = gdal::extension(&upload.filename).ok_or_else(|| Failure::code("no_layer"))?;
    let kind = gdal::kind(&ext);
    let path = uploads.file_path(&upload.id, &upload.filename);
    let source = gdal::source_path(&path, kind);
    let info = gdal::ogrinfo(&source, uploads.timeout)
        .await
        .map_err(|e| match e {
            RunError::Timeout => Failure::code("timeout"),
            RunError::Failed(text) => Failure {
                code: "no_layer",
                detail: Some(text),
            },
        })?;
    let picked = gdal::pick_layer(&info).ok_or_else(|| Failure::code("no_layer"))?;
    if !picked.ignored.is_empty() {
        messages
            .push(json!({ "level": "warning", "code": "layers_ignored", "names": picked.ignored }));
    }
    let srs = upload
        .options
        .get("sourceSrs")
        .and_then(Value::as_u64)
        .and_then(|n| u32::try_from(n).ok());
    if matches!(kind, Kind::Vector { .. }) && !picked.has_crs && srs.is_none() {
        return Err(Failure::code("no_crs"));
    }
    let args = gdal::ogr2ogr_args(
        uploads.target.conn(),
        &source,
        &picked.name,
        source_id,
        kind,
        srs,
    );
    // Progress written every 5 %, by a single writer.
    let (tx, mut rx) = tokio::sync::watch::channel(0u8);
    let writer = {
        let db = db.clone();
        let id = upload.id.clone();
        tokio::spawn(async move {
            let mut written = 0u8;
            while rx.changed().await.is_ok() {
                let p = *rx.borrow_and_update();
                if p >= written.saturating_add(5) || (p == 100 && written < 100) {
                    written = p;
                    let _ = store::progress(&db, &id, f32::from(p)).await;
                }
            }
        })
    };
    let converted = gdal::ogr2ogr(&uploads.target, &args, uploads.timeout, |p| {
        let _ = tx.send(p);
    })
    .await;
    drop(tx);
    let _ = writer.await;
    converted.map_err(Failure::gdal)?;
    publish(db, upload, source_id, kind, messages).await
}

/// One transaction: the checks and the move of the staged table, the source, the view.
async fn publish(
    db: &PgPool,
    upload: &store::Upload,
    source_id: &str,
    kind: Kind,
    messages: &mut Vec<Value>,
) -> Result<Made, Failure> {
    let internal = |e: sqlx::Error| {
        tracing::error!(error = %e, "upload: publish");
        Failure::code("internal")
    };
    let tabular = kind == Kind::Tabular;
    let mut tx = db.begin().await.map_err(internal)?;
    let summary = sqlx::query_scalar!("select mapx_upload_publish($1, $2)", source_id, tabular)
        .fetch_one(&mut *tx)
        .await;
    let summary = match summary {
        Ok(Some(s)) => s,
        Ok(None) => return Err(Failure::code("internal")),
        Err(sqlx::Error::Database(e)) if e.code().as_deref() == Some("MX001") => {
            return Err(match e.message() {
                "no_rows" => Failure::code("no_rows"),
                "no_attribute" => Failure::code("no_attribute"),
                "no_geometry" => Failure::code("no_geometry"),
                _ => Failure::code("internal"),
            });
        }
        Err(e) => return Err(internal(e)),
    };
    let invalid = summary.get("invalid").and_then(Value::as_i64).unwrap_or(0);
    if invalid > 0 {
        messages
            .push(json!({ "level": "warning", "code": "invalid_geometries", "count": invalid }));
    }
    let (services, meta) = source_document(&upload.options, &upload.filename, &summary);
    let source_type = if tabular { "tabular" } else { "vector" };
    sqlx::query!(
        "insert into sources (id, type) values ($1, $2)",
        source_id,
        source_type
    )
    .execute(&mut *tx)
    .await
    .map_err(internal)?;
    sqlx::query!(
        "insert into source_versions (source_id, type, project_id, editor_id, modified_at,
                                      readers, editor_groups, services, data)
         values ($1, $2, $3, $4, now(), '{publishers}', '{publishers}', $5, $6)",
        source_id,
        source_type,
        upload.project_id,
        upload.user_id,
        &services,
        meta
    )
    .execute(&mut *tx)
    .await
    .map_err(internal)?;
    let view = if tabular {
        None
    } else {
        let view_id = ids::view_id().map_err(|_| Failure::code("internal"))?;
        let data = view_document(&upload.options, &upload.filename, &summary, source_id);
        sqlx::query!("insert into views (id, type) values ($1, 'vt')", view_id)
            .execute(&mut *tx)
            .await
            .map_err(internal)?;
        sqlx::query!(
            "insert into view_versions (view_id, type, project_id, editor_id, modified_at,
                                        readers, editor_groups, data)
             values ($1, 'vt', $2, $3, now(), '{self}', '{self}', $4)",
            view_id,
            upload.project_id,
            upload.user_id,
            data
        )
        .execute(&mut *tx)
        .await
        .map_err(internal)?;
        Some(view_id)
    };
    tx.commit().await.map_err(internal)?;
    Ok(Made {
        source: source_id.to_owned(),
        view,
    })
}

/// The title and its language: the given title, else the file name without extension.
fn title(options: &Value, filename: &str) -> (String, String) {
    let opt = |k: &str| options.get(k).and_then(Value::as_str).map(str::to_owned);
    (
        opt("language").unwrap_or_else(|| "en".to_owned()),
        opt("title").unwrap_or_else(|| stem(filename)),
    )
}

/// Services and document of the new source (legacy `registerSource`).
fn source_document(options: &Value, filename: &str, summary: &Value) -> (Vec<String>, Value) {
    let flag = |k: &str| options.get(k).and_then(Value::as_bool).unwrap_or(false);
    let mut services: Vec<String> = Vec::new();
    if flag("enableWms") {
        services.push("gs_ws_b".into());
    }
    if flag("enableDownload") {
        services.push("mx_download".into());
    }
    let (language, title) = title(options, filename);
    let mut meta = json!({ "meta": { "text": { "title": { &language: &title } } } });
    if let Some(bbox) = summary.get("bbox").filter(|b| !b.is_null()) {
        meta["meta"]["spatial"] = json!({ "bbox": bbox });
    }
    (services, meta)
}

/// Document of the new view (legacy view template, `ioAddViewVt`).
fn view_document(options: &Value, filename: &str, summary: &Value, source_id: &str) -> Value {
    let (language, title) = title(options, filename);
    let mut geometry =
        json!({ "type": summary.get("geometry").cloned().unwrap_or(json!("point")) });
    if let Some(b) = summary.get("bbox").filter(|b| !b.is_null()) {
        geometry["extent"] = json!({ "lng1": b["lng_min"], "lat1": b["lat_min"],
                                     "lng2": b["lng_max"], "lat2": b["lat_max"] });
    }
    json!({
        "title": { &language: &title },
        "abstract": { &language: filename },
        "attribute": summary.get("attribute").cloned().unwrap_or(Value::Null),
        "source": { "type": "vector", "layerInfo": { "name": source_id, "maskName": null } },
        "geometry": geometry,
    })
}

/// A file name without its extension: the default title.
fn stem(filename: &str) -> String {
    filename
        .rsplit_once('.')
        .map_or(filename, |(s, _)| s)
        .to_owned()
}

/// At start and every hour: interrupted imports (start only), staged tables
/// (start only), uploads left receiving, files of ended uploads.
pub(super) async fn sweep(db: &PgPool, uploads: &Uploads, at_start: bool) -> sqlx::Result<()> {
    if at_start {
        let n = store::interrupt_running(db).await?;
        if n > 0 {
            tracing::warn!(n, "upload: imports interrupted by a restart");
        }
        for table in store::staged_tables(db).await? {
            sqlx::query!("select mapx_upload_discard($1)", table)
                .execute(db)
                .await?;
        }
    }
    store::expire_receiving(db).await?;
    let ended: std::collections::HashSet<String> =
        store::ended_ids(db).await?.into_iter().collect();
    uploads.remove_files_of(&ended).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{source_document, stem, view_document};
    use serde_json::json;

    #[test]
    fn documents_follow_the_legacy_templates() {
        let summary = json!({ "attribute": { "name": "kind", "type": "string" }, "geometry": "line",
                              "bbox": { "lng_min": 1, "lat_min": 2, "lng_max": 3, "lat_max": 4 } });
        let options = json!({ "language": "fr", "enableWms": true, "enableDownload": true });
        let (services, meta) = source_document(&options, "Rivers.gpkg", &summary);
        assert_eq!(services, ["gs_ws_b", "mx_download"]);
        assert_eq!(
            meta,
            json!({ "meta": { "text": { "title": { "fr": "Rivers" } },
                                           "spatial": { "bbox": summary["bbox"] } } })
        );
        let view = view_document(
            &json!({ "title": "Fleuves" }),
            "Rivers.gpkg",
            &summary,
            "mx_a",
        );
        assert_eq!(view["title"], json!({ "en": "Fleuves" }));
        assert_eq!(view["abstract"], json!({ "en": "Rivers.gpkg" }));
        assert_eq!(
            view["geometry"],
            json!({ "type": "line", "extent": { "lng1": 1, "lat1": 2, "lng2": 3, "lat2": 4 } })
        );
        assert_eq!(
            view["source"]["layerInfo"],
            json!({ "name": "mx_a", "maskName": null })
        );
        // A tabular source has no extent.
        let (_, meta) = source_document(&json!({}), "t.csv", &json!({ "bbox": null }));
        assert!(meta["meta"].get("spatial").is_none());
    }

    #[test]
    fn the_default_title_is_the_file_name_without_extension() {
        assert_eq!(stem("Rivers 2024.gpkg"), "Rivers 2024");
        assert_eq!(stem("noext"), "noext");
    }
}
