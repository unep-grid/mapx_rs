// SPDX-License-Identifier: GPL-3.0-or-later
//! The import of a received upload (docs/uploads.md, "Pipeline"): GDAL into
//! the staging schema, then one transaction publishes the layer, the source
//! and its view. Any failure drops the staged table; the file is removed
//! when the upload ends. A hosted file (`PMTiles`) goes to the object store
//! instead (hosted.rs).

use serde_json::{Value, json};
use sqlx::PgPool;

use super::gdal::{self, RunError};
use super::{Uploads, hosted, ids, store};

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
            RunError::Stopped => Self::code("too_large"),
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

/// A database call retried three times (5 s apart) before giving up.
async fn retried<T, F, Fut>(what: &str, mut call: F) -> Option<T>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = sqlx::Result<T>>,
{
    for attempt in 1..=3 {
        match call().await {
            Ok(v) => return Some(v),
            Err(e) => {
                tracing::error!(error = %e, attempt, "upload: {what}");
                tokio::time::sleep(std::time::Duration::from_secs(5)).await;
            }
        }
    }
    None
}

/// Runs the import of upload `id` (queued), to its end. A job lost to the
/// database (the row stays queued or importing) is ended by the sweep.
pub(super) async fn run(db: PgPool, uploads: Uploads, id: String) {
    let Ok(_permit) = uploads.imports.clone().acquire_owned().await else {
        return;
    };
    let Some(Some(upload)) = retried("read", || store::by_id(&db, &id)).await else {
        return;
    };
    if retried("start", || store::start(&db, &id)).await != Some(true) {
        return;
    }
    let mut messages: Vec<Value> = Vec::new();
    let source_id = ids::source_id();
    let result = match source_id {
        // A hosted file goes to the object store, not GDAL.
        Ok(ref sid) if hosted::extension(&upload.filename).is_some() => {
            let named = title(&upload.options, &upload.filename);
            hosted::import(&db, &uploads, &upload, sid, named)
                .await
                .map_err(Failure::code)
        }
        Ok(ref sid) => import(&db, &uploads, &upload, sid, &mut messages).await,
        Err(_) => Err(Failure::code("internal")),
    };
    if let Err(f) = result {
        if let Ok(sid) = &source_id
            && let Err(e) = sqlx::query!("select mapx_upload_discard($1)", sid)
                .execute(&db)
                .await
        {
            tracing::error!(error = %e, "upload: discard staged table");
        }
        let messages = Value::Array(messages);
        let error = f.json();
        if retried("fail", || store::failed(&db, &id, &error, &messages))
            .await
            .is_none()
        {
            tracing::error!(id, "upload: failure not recorded");
        }
    }
    uploads.remove_file(&upload.id, &upload.filename).await;
}

/// Database bytes of the staged table.
async fn staged_bytes(db: &PgPool, source_id: &str) -> sqlx::Result<i64> {
    sqlx::query_scalar!("select mapx_upload_staged_bytes($1)", source_id)
        .fetch_one(db)
        .await
        .map(Option::unwrap_or_default)
}

async fn import(
    db: &PgPool,
    uploads: &Uploads,
    upload: &store::Upload,
    source_id: &str,
    messages: &mut Vec<Value>,
) -> Result<(), Failure> {
    let ext = gdal::extension(&upload.filename).ok_or_else(|| Failure::code("no_layer"))?;
    let drivers = gdal::drivers(&ext);
    let path = uploads.file_path(&upload.id, &upload.filename);
    let source = gdal::source_path(&path, &ext);
    let info = gdal::ogrinfo(&source, drivers, uploads.timeout)
        .await
        .map_err(|e| match e {
            RunError::Timeout | RunError::Stopped => Failure::code("timeout"),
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
    let tabular = !picked.spatial;
    if !tabular && !picked.has_crs && srs.is_none() {
        return Err(Failure::code("no_crs"));
    }
    let args = gdal::ogr2ogr_args(&gdal::Conversion {
        conn: uploads.target.conn(),
        source: &source,
        drivers,
        layer: &picked.name,
        table: source_id,
        tabular,
        source_srs: srs,
        limit: uploads.max_features,
    });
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
    // The staged table, watched: GDAL stops past the database bytes allowed.
    let watch = async {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            if staged_bytes(db, source_id)
                .await
                .is_ok_and(|b| b > uploads.max_table_bytes)
            {
                return;
            }
        }
    };
    let converted = gdal::ogr2ogr(
        &uploads.target,
        &args,
        uploads.timeout,
        |p| {
            let _ = tx.send(p);
        },
        watch,
    )
    .await;
    drop(tx);
    let _ = writer.await;
    converted.map_err(Failure::gdal)?;
    // And once more at the end: a fast conversion ends between two looks.
    let bytes = staged_bytes(db, source_id).await.map_err(|e| {
        tracing::error!(error = %e, "upload: staged size");
        Failure::code("internal")
    })?;
    if bytes > uploads.max_table_bytes {
        return Err(Failure::code("too_large"));
    }
    publish(
        db,
        upload,
        source_id,
        tabular,
        uploads.max_features,
        messages,
    )
    .await
}

/// One transaction: the checks and the move of the staged table, the source, the view.
/// The upload is marked done in the same transaction: what it made is never
/// reported as failed.
async fn publish(
    db: &PgPool,
    upload: &store::Upload,
    source_id: &str,
    tabular: bool,
    max_features: u64,
    messages: &mut Vec<Value>,
) -> Result<(), Failure> {
    let internal = |e: sqlx::Error| {
        tracing::error!(error = %e, "upload: publish");
        Failure::code("internal")
    };
    let mut tx = db.begin().await.map_err(internal)?;
    // The checks scan the whole table: bounded too.
    sqlx::query!("set local statement_timeout = '15min'")
        .execute(&mut *tx)
        .await
        .map_err(internal)?;
    let max_rows = i64::try_from(max_features).unwrap_or(i64::MAX);
    let wanted = upload.options.get("attribute").and_then(Value::as_str);
    let summary = sqlx::query_scalar!(
        "select mapx_upload_publish($1, $2, $3, $4)",
        source_id,
        tabular,
        max_rows,
        wanted
    )
    .fetch_one(&mut *tx)
    .await;
    let summary = match summary {
        Ok(Some(s)) => s,
        Ok(None) => return Err(Failure::code("internal")),
        Err(sqlx::Error::Database(e)) if e.code().as_deref() == Some("MX001") => {
            return Err(match e.message() {
                "no_rows" => Failure::code("no_rows"),
                "too_many_features" => Failure::code("too_many_features"),
                "no_attribute" => Failure::code("no_attribute"),
                "no_geometry" => Failure::code("no_geometry"),
                _ => Failure::code("internal"),
            });
        }
        Err(sqlx::Error::Database(e)) if e.code().as_deref() == Some("57014") => {
            return Err(Failure::code("timeout"));
        }
        Err(e) => return Err(internal(e)),
    };
    warnings(&summary, wanted, messages);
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
    let create_view = upload.options.get("createView").and_then(Value::as_bool) != Some(false);
    let view = if tabular || !create_view {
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
    let messages = Value::Array(std::mem::take(messages));
    if !store::done(&mut tx, &upload.id, source_id, view.as_deref(), &messages)
        .await
        .map_err(internal)?
    {
        return Err(Failure::code("internal"));
    }
    tx.commit().await.map_err(internal)?;
    Ok(())
}

/// Warnings of the publish checks: the attribute asked for is missing, invalid geometries kept.
fn warnings(summary: &Value, wanted: Option<&str>, messages: &mut Vec<Value>) {
    if summary.get("attributeMissing").and_then(Value::as_bool) == Some(true) {
        messages.push(json!({ "level": "warning", "code": "attribute_missing", "name": wanted }));
    }
    let invalid = summary.get("invalid").and_then(Value::as_i64).unwrap_or(0);
    if invalid > 0 {
        messages
            .push(json!({ "level": "warning", "code": "invalid_geometries", "count": invalid }));
    }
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

/// Before serving: imports cut by a restart end as interrupted, staged tables are dropped.
pub(super) async fn recover(db: &PgPool) -> sqlx::Result<()> {
    let n = store::interrupt(db, true, 0).await?;
    if n > 0 {
        tracing::warn!(n, "upload: imports interrupted by a restart");
    }
    for table in store::staged_tables(db).await? {
        sqlx::query!("select mapx_upload_discard($1)", table)
            .execute(db)
            .await?;
    }
    Ok(())
}

/// Every hour: imports idle past their limits, uploads left receiving, and
/// files an hour old that no active upload needs (ended, canceled, deleted
/// with their project or user, or never registered).
pub(super) async fn sweep(db: &PgPool, uploads: &Uploads) -> sqlx::Result<()> {
    // GDAL twice (inspection, conversion) and the publish checks.
    let idle = uploads.timeout.as_secs() / 60 * 2 + 30;
    store::interrupt(db, false, i32::try_from(idle).unwrap_or(i32::MAX)).await?;
    store::expire_receiving(db).await?;
    let old = uploads
        .files_older_than(std::time::Duration::from_secs(3600))
        .await;
    for batch in old.chunks(1000) {
        let ids: Vec<String> = batch.iter().map(|(id, _)| id.clone()).collect();
        let active: std::collections::HashSet<String> =
            store::active_among(db, &ids).await?.into_iter().collect();
        for (id, path) in batch {
            if !active.contains(id) {
                let _ = tokio::fs::remove_file(path).await;
            }
        }
    }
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
