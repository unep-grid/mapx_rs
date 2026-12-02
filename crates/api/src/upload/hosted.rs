// SPDX-License-Identifier: GPL-3.0-or-later
//! The import of a hosted file (docs/hosted.md, D-20): no GDAL and no table.
//! The header is checked, the file goes to the object store under its
//! SHA-256, then one transaction makes the source and marks the upload
//! done. A failed transaction removes the stored object.

use serde_json::{Value, json};
use sqlx::PgPool;
use tokio::io::AsyncReadExt;

use super::{Uploads, ids, store};
use crate::hosted::{object_key, pmtiles, sha256_file};

/// Extensions of hosted files, lower case.
const EXTENSIONS: [&str; 1] = ["pmtiles"];

/// The extension of `filename` when it is a hosted file.
#[must_use]
pub fn extension(filename: &str) -> Option<String> {
    let (_, ext) = filename.rsplit_once('.')?;
    let ext = ext.to_ascii_lowercase();
    EXTENSIONS.contains(&ext.as_str()).then_some(ext)
}

/// The source document: its title (`meta`), the stored file, its header and vector layers.
fn source_document(
    language: &str,
    title: &str,
    file: &Value,
    header: &pmtiles::Header,
    layers: &[Value],
) -> Value {
    let [w, s, e, n] = header.bounds;
    let mut pmtiles = header.to_json();
    pmtiles["layers"] = json!(layers);
    json!({
        "meta": {
            "text": { "title": { language: title } },
            "spatial": { "bbox": { "lng_min": w, "lat_min": s, "lng_max": e, "lat_max": n } },
        },
        "file": file,
        "pmtiles": pmtiles,
    })
}

/// The document of its view (type `vp`): title, file name as abstract, the
/// source by id and its first vector layer (null: raster tiles), the kind of
/// geometry of that layer, its extent.
fn view_document(
    language: &str,
    title: &str,
    filename: &str,
    source_id: &str,
    header: &pmtiles::Header,
    layers: &[Value],
) -> Value {
    let [w, s, e, n] = header.bounds;
    let first = layers.first().filter(|_| header.is_vector());
    let mut geometry = json!({ "extent": { "lng1": w, "lat1": s, "lng2": e, "lat2": n } });
    if let Some(kind) = first.and_then(|l| l["geometry"].as_str()) {
        geometry["type"] = json!(kind);
    }
    json!({
        "title": { language: title },
        "abstract": { language: filename },
        "source": { "type": "pmtiles", "id": source_id, "layer": first.map(|l| l["id"].clone()), "tileType": header.to_json()["tileType"] },
        "geometry": geometry,
    })
}

/// Imports upload `upload` as source `source_id`; an error code on failure (docs/uploads.md).
pub(super) async fn import(
    db: &PgPool,
    uploads: &Uploads,
    upload: &store::Upload,
    source_id: &str,
    (language, title): (String, String),
) -> Result<(), &'static str> {
    let Some(objects) = uploads.objects.as_ref() else {
        return Err("unsupported_format");
    };
    let path = uploads.file_path(&upload.id, &upload.filename);
    let size = u64::try_from(upload.size).map_err(|_| "internal")?;
    let mut head = vec![0u8; pmtiles::HEADER_LEN];
    let mut file = tokio::fs::File::open(&path).await.map_err(|e| {
        tracing::error!(error = %e, "upload: open hosted file");
        "internal"
    })?;
    if file.read_exact(&mut head).await.is_err() {
        return Err(pmtiles::Invalid::NotPmtiles.code());
    }
    drop(file);
    let header = pmtiles::parse(&head, size).map_err(|e| e.code())?;
    let layers = read_layers(&path, &header).await;
    let _ = store::progress(db, &upload.id, 10.0).await;
    // Hashing and storing a large file report no progress: a heartbeat keeps
    // the sweep from taking the import for idle.
    let heartbeat = {
        let (db, id) = (db.clone(), upload.id.clone());
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(HEARTBEAT).await;
                let _ = store::progress(&db, &id, 50.0).await;
            }
        })
    };
    let stored = tokio::time::timeout(uploads.timeout, store_file(objects, &path, source_id)).await;
    heartbeat.abort();
    let key = stored.map_err(|_| "timeout")??;
    let (key, sha256) = key;
    let file = json!({ "key": key, "size": size, "sha256": sha256, "format": "pmtiles" });
    let data = source_document(&language, &title, &file, &header, &layers);
    let create_view = upload.options.get("createView").and_then(Value::as_bool) != Some(false);
    let view = create_view.then(|| {
        view_document(
            &language,
            &title,
            &upload.filename,
            source_id,
            &header,
            &layers,
        )
    });
    if let Err(code) = publish(db, upload, source_id, &data, view.as_ref()).await {
        // A commit whose answer was lost may have made the source: its file stays then.
        match sqlx::query_scalar!(
            "select exists (select 1 from sources where id = $1)",
            source_id
        )
        .fetch_one(db)
        .await
        {
            Ok(Some(false)) => remove(objects, &key).await,
            Ok(_) => {}
            Err(e) => tracing::error!(error = %e, "upload: hosted source unknown, its file kept"),
        }
        return Err(code);
    }
    Ok(())
}

/// The vector layers of the archive metadata; none when it is too large,
/// compressed otherwise than gzip, or unreadable (the file stays valid).
async fn read_layers(path: &std::path::Path, header: &pmtiles::Header) -> Vec<Value> {
    use tokio::io::AsyncSeekExt;
    let (offset, len, compression) = header.metadata;
    if len == 0 || len > pmtiles::METADATA_MAX {
        return Vec::new();
    }
    let Ok(mut file) = tokio::fs::File::open(path).await else {
        return Vec::new();
    };
    let mut bytes = vec![0u8; usize::try_from(len).unwrap_or_default()];
    if file.seek(std::io::SeekFrom::Start(offset)).await.is_err()
        || file.read_exact(&mut bytes).await.is_err()
    {
        return Vec::new();
    }
    pmtiles::metadata(&bytes, compression)
        .map(|m| pmtiles::layers(&m))
        .unwrap_or_default()
}

/// How often a long hash or store refreshes the import.
const HEARTBEAT: std::time::Duration = std::time::Duration::from_secs(60);

/// Hashes the file and stores it under its key; `(key, sha256)`. A failed
/// store removes what it may have written (an answer lost after the write).
async fn store_file(
    objects: &crate::hosted::Objects,
    path: &std::path::Path,
    source_id: &str,
) -> Result<(String, String), &'static str> {
    let sha256 = sha256_file(path).await.map_err(|e| {
        tracing::error!(error = %e, "upload: hash hosted file");
        "internal"
    })?;
    let key = object_key(source_id, &sha256, "pmtiles");
    if let Err(e) = objects
        .put_file(&key, path, "application/vnd.pmtiles")
        .await
    {
        tracing::error!(error = %e, "upload: store hosted file");
        remove(objects, &key).await;
        return Err("storage");
    }
    Ok((key, sha256))
}

async fn remove(objects: &crate::hosted::Objects, key: &str) {
    if let Err(e) = objects.delete(key).await {
        tracing::error!(error = %e, "upload: remove hosted file");
    }
}

/// The source, readers and editors as an uploaded vector source, and the upload done, in one transaction.
async fn publish(
    db: &PgPool,
    upload: &store::Upload,
    source_id: &str,
    data: &Value,
    view: Option<&Value>,
) -> Result<(), &'static str> {
    let internal = |e: sqlx::Error| {
        tracing::error!(error = %e, "upload: publish hosted");
        "internal"
    };
    let mut tx = db.begin().await.map_err(internal)?;
    sqlx::query!(
        "insert into sources (id, type) values ($1, 'pmtiles')",
        source_id
    )
    .execute(&mut *tx)
    .await
    .map_err(internal)?;
    sqlx::query!(
        "insert into source_versions (source_id, type, project_id, editor_id, modified_at,
                                      readers, editor_groups, data)
         values ($1, 'pmtiles', $2, $3, now(), '{publishers}', '{publishers}', $4)",
        source_id,
        upload.project_id,
        upload.user_id,
        data
    )
    .execute(&mut *tx)
    .await
    .map_err(internal)?;
    let view_id = match view {
        None => None,
        Some(data) => {
            let view_id = ids::view_id().map_err(|_| "internal")?;
            sqlx::query!("insert into views (id, type) values ($1, 'vp')", view_id)
                .execute(&mut *tx)
                .await
                .map_err(internal)?;
            sqlx::query!(
                "insert into view_versions (view_id, type, project_id, editor_id, modified_at,
                                            readers, editor_groups, data)
                 values ($1, 'vp', $2, $3, now(), '{self}', '{self}', $4)",
                view_id,
                upload.project_id,
                upload.user_id,
                data
            )
            .execute(&mut *tx)
            .await
            .map_err(internal)?;
            Some(view_id)
        }
    };
    if !store::done(
        &mut tx,
        &upload.id,
        source_id,
        view_id.as_deref(),
        &json!([]),
    )
    .await
    .map_err(internal)?
    {
        return Err("internal");
    }
    tx.commit().await.map_err(internal)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hosted_files_by_extension() {
        assert_eq!(extension("World.PMTiles").as_deref(), Some("pmtiles"));
        assert_eq!(extension("a.gpkg"), None);
        assert_eq!(extension("pmtiles"), None);
    }

    #[test]
    fn the_source_document_holds_title_file_and_header() {
        let header = pmtiles::parse(&pmtiles::tests::header(), 10_000).expect("header");
        let file = json!({ "key": "sources/s/x.pmtiles", "size": 10_000 });
        let layers = [json!({ "id": "lakes", "geometry": "polygon", "fields": {} })];
        let d = source_document("fr", "Lacs", &file, &header, &layers);
        assert_eq!(d["pmtiles"]["layers"][0]["id"], "lakes");
        let v = view_document("fr", "Lacs", "lacs.pmtiles", "mx_a", &header, &layers);
        assert_eq!(
            v["source"],
            json!({ "type": "pmtiles", "id": "mx_a", "layer": "lakes", "tileType": "mvt" })
        );
        assert_eq!(v["geometry"]["type"], "polygon");
        let none = view_document("fr", "Lacs", "lacs.pmtiles", "mx_a", &header, &[]);
        assert!(none["source"]["layer"].is_null());
        assert_eq!(d["meta"]["text"]["title"], json!({ "fr": "Lacs" }));
        assert_eq!(d["meta"]["spatial"]["bbox"]["lng_max"], 6.5);
        assert_eq!(d["file"], file);
        assert_eq!(d["pmtiles"]["tileType"], "mvt");
    }
}
