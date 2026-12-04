// SPDX-License-Identifier: GPL-3.0-or-later
//! The import of a hosted file (docs/hosted.md, D-20): no table. A
//! `PMTiles` archive is checked (its header) and stored as it is; a `GeoTIFF`
//! is converted to a COG (raster.rs) and the COG stored. Files go to the
//! object store under their SHA-256, then one transaction makes the source
//! (and its view) and marks the upload done. A failed transaction removes
//! the stored object.

use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicU8, Ordering};

use serde_json::{Value, json};
use sqlx::PgPool;
use tokio::io::AsyncReadExt;

use super::{Uploads, gdal, ids, raster, store};
use crate::hosted::{Objects, object_key, pmtiles, sha256_file};

/// Extensions of hosted files, lower case.
const EXTENSIONS: [&str; 3] = ["pmtiles", "tif", "tiff"];

/// The extension of `filename` when it is a hosted file.
#[must_use]
pub fn extension(filename: &str) -> Option<String> {
    let (_, ext) = filename.rsplit_once('.')?;
    let ext = ext.to_ascii_lowercase();
    EXTENSIONS.contains(&ext.as_str()).then_some(ext)
}

/// What a hosted file becomes: the types of its source and view, how its
/// stored file is named and served.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Kind {
    source: &'static str,
    view: &'static str,
    ext: &'static str,
    content_type: &'static str,
}

const PMTILES: Kind = Kind {
    source: "pmtiles",
    view: "vp",
    ext: "pmtiles",
    content_type: "application/vnd.pmtiles",
};
const COG: Kind = Kind {
    source: "cog",
    view: "vr",
    ext: "tif",
    content_type: "image/tiff",
};

/// The source document: its title and box (`meta`), the stored file, and
/// what the map reads of it under `key` (`pmtiles` or `cog`).
fn source_document(
    language: &str,
    title: &str,
    file: &Value,
    extent: [f64; 4],
    (key, entry): (&str, Value),
) -> Value {
    let [w, s, e, n] = extent;
    let mut doc = json!({
        "meta": {
            "text": { "title": { language: title } },
            "spatial": { "bbox": { "lng_min": w, "lat_min": s, "lng_max": e, "lat_max": n } },
        },
        "file": file,
    });
    doc[key] = entry;
    doc
}

/// The document of a view: title, file name as abstract, its source, extent.
fn view_document(
    language: &str,
    title: &str,
    filename: &str,
    source: &Value,
    extent: [f64; 4],
) -> Value {
    let [w, s, e, n] = extent;
    json!({
        "title": { language: title },
        "abstract": { language: filename },
        "source": source,
        "geometry": { "extent": { "lng1": w, "lat1": s, "lng2": e, "lat2": n } },
    })
}

/// A `vp` view: the archive's first vector layer (null: raster tiles), the
/// kind of geometry of that layer, the tile type.
fn pmtiles_view(
    language: &str,
    title: &str,
    filename: &str,
    source_id: &str,
    header: &pmtiles::Header,
    layers: &[Value],
) -> Value {
    let first = layers.first().filter(|_| header.is_vector());
    let source = json!({
        "type": "pmtiles",
        "id": source_id,
        "layer": first.map(|l| l["id"].clone()),
        "tileType": header.to_json()["tileType"],
    });
    let mut v = view_document(language, title, filename, &source, header.bounds);
    if let Some(kind) = first.and_then(|l| l["geometry"].as_str()) {
        v["geometry"]["type"] = json!(kind);
    }
    v
}

/// A `vr` view: its COG and first style (raster.rs).
fn cog_view(
    language: &str,
    title: &str,
    filename: &str,
    source_id: &str,
    r: &raster::Raster,
    extent: [f64; 4],
) -> Value {
    let mut source = json!({ "type": "cog", "id": source_id });
    if let Some(zoom) = r.zoom {
        source["zoom"] = json!(zoom);
    }
    let mut v = view_document(language, title, filename, &source, extent);
    v["style"] = raster::default_style(r);
    v
}

/// Imports upload `upload` as source `source_id`; an error code on failure (docs/uploads.md).
pub(super) async fn import(
    db: &PgPool,
    uploads: &Uploads,
    upload: &store::Upload,
    source_id: &str,
    named: (String, String),
) -> Result<(), &'static str> {
    let Some(objects) = uploads.objects.as_ref() else {
        return Err("unsupported_format");
    };
    let progress = Ticker::start(db, &upload.id);
    let to = Target {
        db,
        uploads,
        objects,
        upload,
        source_id,
    };
    let done = match extension(&upload.filename).as_deref() {
        Some("pmtiles") => import_pmtiles(&to, named, &progress).await,
        Some(_) => import_cog(&to, named, &progress).await,
        None => Err("unsupported_format"),
    };
    progress.stop();
    done
}

/// Where an import goes.
struct Target<'a> {
    db: &'a PgPool,
    uploads: &'a Uploads,
    objects: &'a Objects,
    upload: &'a store::Upload,
    source_id: &'a str,
}

async fn import_pmtiles(
    to: &Target<'_>,
    (language, title): (String, String),
    progress: &Ticker,
) -> Result<(), &'static str> {
    let upload = to.upload;
    let path = to.uploads.file_path(&upload.id, &upload.filename);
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
    progress.set(10);
    let (key, sha256) = timed(to.uploads, store_file(to, &path, PMTILES)).await?;
    let file = json!({ "key": key, "size": size, "sha256": sha256, "format": "pmtiles" });
    let mut entry = header.to_json();
    entry["layers"] = json!(layers);
    let data = source_document(&language, &title, &file, header.bounds, ("pmtiles", entry));
    let view = wants_view(upload).then(|| {
        pmtiles_view(
            &language,
            &title,
            &upload.filename,
            to.source_id,
            &header,
            &layers,
        )
    });
    finish(to, PMTILES, &data, view.as_ref(), &key).await
}

async fn import_cog(
    to: &Target<'_>,
    (language, title): (String, String),
    progress: &Ticker,
) -> Result<(), &'static str> {
    let (upload, uploads) = (to.upload, to.uploads);
    let path = uploads.file_path(&upload.id, &upload.filename);
    let info = raster::info(&path, false, uploads.timeout)
        .await
        .map_err(|_| "not_raster")?;
    // The extent of the file itself (the COG covers whole map tiles).
    let extent = raster::read(&info)?.extent;
    progress.set(5);
    let cog = path.with_extension("cog.tif");
    // The COG, watched: a reprojection can make it much larger than the upload.
    let max = uploads.max_hosted_bytes;
    let watch = async {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            if tokio::fs::metadata(&cog).await.is_ok_and(|m| m.len() > max) {
                return;
            }
        }
    };
    let converted = raster::to_cog(
        &path,
        &cog,
        uploads.timeout,
        |p| progress.set(u8::try_from(5 + u16::from(p) * 7 / 10).unwrap_or(75)),
        watch,
    )
    .await;
    let stored = async {
        converted.map_err(|e| match e {
            gdal::RunError::Stopped => "too_large",
            gdal::RunError::Timeout => "timeout",
            gdal::RunError::Failed(_) => {
                tracing::error!(error = ?e, "upload: COG conversion");
                "conversion"
            }
        })?;
        let info = raster::info(&cog, true, uploads.timeout)
            .await
            .map_err(|_| "conversion")?;
        let r = raster::read(&info)?;
        progress.set(80);
        let size = tokio::fs::metadata(&cog)
            .await
            .map_err(|_| "internal")?
            .len();
        if size > max {
            return Err("too_large");
        }
        let (key, sha256) = timed(uploads, store_file(to, &cog, COG)).await?;
        Ok::<_, &'static str>((r, key, sha256, size))
    }
    .await;
    // The COG is in the store now (or failed): its local copy goes.
    let _ = tokio::fs::remove_file(&cog).await;
    let (r, key, sha256, size) = stored?;
    let file = json!({ "key": key, "size": size, "sha256": sha256, "format": "cog" });
    let data = source_document(
        &language,
        &title,
        &file,
        extent,
        ("cog", raster::to_json(&r)),
    );
    let view = wants_view(upload).then(|| {
        cog_view(
            &language,
            &title,
            &upload.filename,
            to.source_id,
            &r,
            extent,
        )
    });
    finish(to, COG, &data, view.as_ref(), &key).await
}

fn wants_view(upload: &store::Upload) -> bool {
    upload.options.get("createView").and_then(Value::as_bool) != Some(false)
}

/// A store within the import timeout.
async fn timed<T>(
    uploads: &Uploads,
    f: impl std::future::Future<Output = Result<T, &'static str>>,
) -> Result<T, &'static str> {
    tokio::time::timeout(uploads.timeout, f)
        .await
        .map_err(|_| "timeout")?
}

/// Publishes; a failure removes the stored file unless the source was made
/// (a commit whose answer was lost: its file stays then).
async fn finish(
    to: &Target<'_>,
    kind: Kind,
    data: &Value,
    view: Option<&Value>,
    key: &str,
) -> Result<(), &'static str> {
    let Err(code) = publish(to, kind, data, view).await else {
        return Ok(());
    };
    match sqlx::query_scalar!(
        "select exists (select 1 from sources where id = $1)",
        to.source_id
    )
    .fetch_one(to.db)
    .await
    {
        Ok(Some(false)) => remove(to.objects, key).await,
        Ok(_) => {}
        Err(e) => tracing::error!(error = %e, "upload: hosted source unknown, its file kept"),
    }
    Err(code)
}

/// The vector layers of the archive metadata; none when it is too large,
/// compressed otherwise than gzip, or unreadable (the file stays valid).
async fn read_layers(path: &Path, header: &pmtiles::Header) -> Vec<Value> {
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

/// The progress of an import, written every few seconds when it moved and
/// at least every minute (a long hash or store reports nothing: the sweep
/// must not take the import for idle).
struct Ticker {
    value: Arc<AtomicU8>,
    task: tokio::task::JoinHandle<()>,
}

const TICK: std::time::Duration = std::time::Duration::from_secs(2);
const HEARTBEAT_TICKS: u32 = 30;

impl Ticker {
    fn start(db: &PgPool, id: &str) -> Self {
        let value = Arc::new(AtomicU8::new(0));
        let (db, id, seen) = (db.clone(), id.to_owned(), value.clone());
        let task = tokio::spawn(async move {
            let (mut last, mut idle) = (0u8, 0u32);
            loop {
                tokio::time::sleep(TICK).await;
                let now = seen.load(Ordering::Relaxed);
                idle += 1;
                if now != last || idle >= HEARTBEAT_TICKS {
                    let _ = store::progress(&db, &id, f32::from(now)).await;
                    (last, idle) = (now, 0);
                }
            }
        });
        Self { value, task }
    }

    fn set(&self, percent: u8) {
        self.value.store(percent.min(99), Ordering::Relaxed);
    }

    fn stop(&self) {
        self.task.abort();
    }
}

/// Hashes the file and stores it under its key; `(key, sha256)`. A failed
/// store removes what it may have written (an answer lost after the write).
async fn store_file(
    to: &Target<'_>,
    path: &Path,
    kind: Kind,
) -> Result<(String, String), &'static str> {
    let sha256 = sha256_file(path).await.map_err(|e| {
        tracing::error!(error = %e, "upload: hash hosted file");
        "internal"
    })?;
    let key = object_key(to.source_id, &sha256, kind.ext);
    if let Err(e) = to.objects.put_file(&key, path, kind.content_type).await {
        tracing::error!(error = %e, "upload: store hosted file");
        remove(to.objects, &key).await;
        return Err("storage");
    }
    Ok((key, sha256))
}

async fn remove(objects: &Objects, key: &str) {
    if let Err(e) = objects.delete(key).await {
        tracing::error!(error = %e, "upload: remove hosted file");
    }
}

/// The source, readers and editors as an uploaded vector source, its view,
/// and the upload done, in one transaction.
async fn publish(
    to: &Target<'_>,
    kind: Kind,
    data: &Value,
    view: Option<&Value>,
) -> Result<(), &'static str> {
    let internal = |e: sqlx::Error| {
        tracing::error!(error = %e, "upload: publish hosted");
        "internal"
    };
    let upload = to.upload;
    let mut tx = to.db.begin().await.map_err(internal)?;
    sqlx::query!(
        "insert into sources (id, type) values ($1, $2)",
        to.source_id,
        kind.source
    )
    .execute(&mut *tx)
    .await
    .map_err(internal)?;
    sqlx::query!(
        "insert into source_versions (source_id, type, project_id, editor_id, modified_at,
                                      readers, editor_groups, data)
         values ($1, $2, $3, $4, now(), '{publishers}', '{publishers}', $5)",
        to.source_id,
        kind.source,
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
            sqlx::query!(
                "insert into views (id, type) values ($1, $2)",
                view_id,
                kind.view
            )
            .execute(&mut *tx)
            .await
            .map_err(internal)?;
            sqlx::query!(
                "insert into view_versions (view_id, type, project_id, editor_id, modified_at,
                                            readers, editor_groups, data)
                 values ($1, $2, $3, $4, now(), '{self}', '{self}', $5)",
                view_id,
                kind.view,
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
        to.source_id,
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
        assert_eq!(extension("dem.TIF").as_deref(), Some("tif"));
        assert_eq!(extension("dem.tiff").as_deref(), Some("tiff"));
        assert_eq!(extension("a.gpkg"), None);
        assert_eq!(extension("pmtiles"), None);
    }

    #[test]
    fn the_source_document_holds_title_file_and_header() {
        let header = pmtiles::parse(&pmtiles::tests::header(), 10_000).expect("header");
        let file = json!({ "key": "sources/s/x.pmtiles", "size": 10_000 });
        let layers = [json!({ "id": "lakes", "geometry": "polygon", "fields": {} })];
        let mut entry = header.to_json();
        entry["layers"] = json!(layers);
        let d = source_document("fr", "Lacs", &file, header.bounds, ("pmtiles", entry));
        assert_eq!(d["pmtiles"]["layers"][0]["id"], "lakes");
        let v = pmtiles_view("fr", "Lacs", "lacs.pmtiles", "mx_a", &header, &layers);
        assert_eq!(
            v["source"],
            json!({ "type": "pmtiles", "id": "mx_a", "layer": "lakes", "tileType": "mvt" })
        );
        assert_eq!(v["geometry"]["type"], "polygon");
        let none = pmtiles_view("fr", "Lacs", "lacs.pmtiles", "mx_a", &header, &[]);
        assert!(none["source"]["layer"].is_null());
        assert_eq!(d["meta"]["text"]["title"], json!({ "fr": "Lacs" }));
        assert_eq!(d["meta"]["spatial"]["bbox"]["lng_max"], 6.5);
        assert_eq!(d["file"], file);
        assert_eq!(d["pmtiles"]["tileType"], "mvt");
    }

    #[test]
    fn a_cog_view_names_its_source_and_first_style() {
        let r = raster::Raster {
            bands: vec![raster::Band {
                kind: "Float32".into(),
                interp: "Gray".into(),
                nodata: None,
                stats: Some(raster::Stats {
                    min: 0.0,
                    max: 10.0,
                    mean: 5.0,
                    std: 1.0,
                }),
                hist: None,
            }],
            extent: [6.0, 46.0, 7.0, 47.0],
            zoom: Some(8),
        };
        let v = cog_view("en", "DEM", "dem.tif", "mx_b", &r, r.extent);
        assert_eq!(
            v["source"],
            json!({ "type": "cog", "id": "mx_b", "zoom": 8 })
        );
        assert_eq!(v["style"]["band"], 1);
        assert_eq!(v["geometry"]["extent"]["lng2"], 7.0);
        assert_eq!(COG.ext, "tif");
    }
}
