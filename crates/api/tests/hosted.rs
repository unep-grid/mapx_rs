// SPDX-License-Identifier: GPL-3.0-or-later
//! Hosted files (docs/hosted.md): a `PMTiles` upload becomes a source and a
//! `vp` view, whose file the map reads in byte ranges through the API, as
//! the caller reads the view.

mod common;

use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use common::{app_with_hosted, get, member, project, send, session, user};
use http_body_util::BodyExt;
use mapx_api::hosted::Objects;
use mapx_api::upload::Uploads;
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

/// Made-up features, zooms 0–6 (`fixtures/hosted/make.sh`).
const TINY: &[u8] = include_bytes!("../../../fixtures/hosted/tiny.pmtiles");

struct Answer {
    status: StatusCode,
    headers: axum::http::HeaderMap,
    body: Vec<u8>,
}

async fn raw(
    app: &Router,
    method: &str,
    path: &str,
    cookie: &str,
    extra: &[(&str, &str)],
) -> Answer {
    let mut req = Request::builder()
        .method(method)
        .uri(path)
        .header(header::COOKIE, cookie);
    for (k, v) in extra {
        req = req.header(*k, *v);
    }
    let res = app
        .clone()
        .oneshot(req.body(Body::empty()).expect("request"))
        .await
        .expect("response");
    let status = res.status();
    let headers = res.headers().clone();
    let body = res
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes()
        .to_vec();
    Answer {
        status,
        headers,
        body,
    }
}

/// Uploads the fixture as the publisher; the upload once ended.
async fn upload(app: &Router, cookie: &str) -> Value {
    upload_file(app, cookie, "tiny.pmtiles", TINY).await
}

/// Uploads `bytes` as `name`; the upload once ended.
async fn upload_file(app: &Router, cookie: &str, name: &str, bytes: &[u8]) -> Value {
    let (status, up) = send(
        app,
        "POST",
        "/projects/P/uploads",
        Some(cookie),
        &json!({ "filename": name, "size": bytes.len() }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{up}");
    let path = format!("/projects/P/uploads/{}", up["id"].as_str().expect("id"));
    let req = Request::patch(&path)
        .header(header::COOKIE, cookie)
        .header("upload-offset", "0")
        .header(header::CONTENT_TYPE, "application/offset+octet-stream")
        .body(Body::from(bytes.to_vec()))
        .expect("request");
    assert_eq!(
        app.clone().oneshot(req).await.expect("patch").status(),
        StatusCode::OK
    );
    for _ in 0..300 {
        let (_, up) = get(app, &path, Some(cookie)).await;
        if matches!(up["state"].as_str(), Some("done" | "failed")) {
            return up;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the import did not end");
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_pmtiles_view_is_read_in_byte_ranges_by_its_readers(db: PgPool) {
    project(&db, "P", true).await;
    let p = user(&db, "pub@x.org").await;
    let m = user(&db, "member@x.org").await;
    member(&db, "P", p, "publisher").await;
    member(&db, "P", m, "member").await;
    let dir = std::env::temp_dir().join(format!("mapx-hosted-{p}"));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("dir");
    let objects = Objects::memory();
    let uploads = Uploads::new(&dir, &common::database_url(&db))
        .expect("uploads")
        .with_objects(objects.clone(), 1_000_000);
    let app = app_with_hosted(db.clone(), uploads, Some(objects));
    let publisher = session(&db, p).await;
    let reader = session(&db, m).await;

    let up = upload(&app, &publisher).await;
    assert_eq!(up["state"], "done", "{up}");
    let view = up["viewId"].as_str().expect("a vp view");
    let (status, list) = get(&app, "/projects/P/views", Some(&publisher)).await;
    assert_eq!(status, StatusCode::OK);
    let row = list["views"]
        .as_array()
        .expect("views")
        .iter()
        .find(|v| v["id"] == view)
        .expect("listed")
        .clone();
    assert_eq!(row["type"], "vp");
    assert_eq!(row["data"]["source"]["id"], up["sourceId"]);
    // The layer of the fixture, read from its metadata.
    assert_eq!(row["data"]["source"]["layer"], "tiny");
    let file = format!("/projects/P/views/{view}/file");

    // The header, then the tail: exact bytes, bounded and revalidated.
    let a = raw(&app, "GET", &file, &publisher, &[("range", "bytes=0-126")]).await;
    assert_eq!(a.status, StatusCode::PARTIAL_CONTENT);
    assert_eq!(a.body, &TINY[..127]);
    assert_eq!(
        a.headers[header::CONTENT_RANGE],
        format!("bytes 0-126/{}", TINY.len())
    );
    assert_eq!(a.headers[header::CACHE_CONTROL], "private, no-cache");
    let etag = a.headers[header::ETAG].to_str().expect("etag").to_owned();
    let tail = raw(&app, "GET", &file, &publisher, &[("range", "bytes=-10")]).await;
    assert_eq!(tail.body, &TINY[TINY.len() - 10..]);
    let same = raw(
        &app,
        "GET",
        &file,
        &publisher,
        &[("range", "bytes=0-9"), ("if-none-match", &etag)],
    )
    .await;
    assert_eq!(same.status, StatusCode::NOT_MODIFIED);
    let head = raw(&app, "HEAD", &file, &publisher, &[]).await;
    assert_eq!(head.headers[header::CONTENT_LENGTH], TINY.len().to_string());

    // No range, or past the end.
    let whole = raw(&app, "GET", &file, &publisher, &[]).await;
    assert_eq!(whole.status, StatusCode::BAD_REQUEST);
    let past = raw(
        &app,
        "GET",
        &file,
        &publisher,
        &[("range", "bytes=999999-")],
    )
    .await;
    assert_eq!(past.status, StatusCode::RANGE_NOT_SATISFIABLE);
    assert_eq!(
        past.headers[header::CONTENT_RANGE],
        format!("bytes */{}", TINY.len())
    );

    // The view is the uploader's own (`self`): another member does not read it.
    let other = raw(&app, "GET", &file, &reader, &[("range", "bytes=0-9")]).await;
    assert_eq!(other.status, StatusCode::NOT_FOUND);
    // Shared with the members: they read it.
    sqlx::query!(
        "update view_versions set readers = '{members}' where view_id = $1",
        view
    )
    .execute(&db)
    .await
    .expect("share");
    let shared = raw(&app, "GET", &file, &reader, &[("range", "bytes=0-9")]).await;
    assert_eq!(shared.status, StatusCode::PARTIAL_CONTENT);
    let _ = std::fs::remove_dir_all(&dir);
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_pmtiles_view_styles_a_field_of_its_layer(db: PgPool) {
    project(&db, "P", true).await;
    let p = user(&db, "pub@x.org").await;
    member(&db, "P", p, "publisher").await;
    let dir = std::env::temp_dir().join(format!("mapx-hosted-style-{p}"));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("dir");
    let objects = Objects::memory();
    let uploads = Uploads::new(&dir, &common::database_url(&db))
        .expect("uploads")
        .with_objects(objects.clone(), 1_000_000);
    let app = app_with_hosted(db.clone(), uploads, Some(objects));
    let publisher = session(&db, p).await;
    let up = upload(&app, &publisher).await;
    let view = up["viewId"].as_str().expect("a vp view");
    assert_eq!(up["state"], "done", "{up}");

    // The form lists the layers of the archive and their fields.
    let (status, form) = get(
        &app,
        &format!("/projects/P/views/{view}/edit"),
        Some(&publisher),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{form}");
    assert_eq!(form["view"]["data"]["source"]["tileType"], "mvt");
    let layer = &form["layers"][0];
    assert_eq!(layer["id"], "tiny");
    assert_eq!(layer["fields"]["value"], "Number");
    let version = form["view"]["versionId"]
        .as_str()
        .expect("version")
        .to_owned();

    // A field of another layer, or none of its fields: refused.
    let path = format!("/projects/P/views/{view}");
    let bad = json!({ "versionId": version, "hosted": { "layer": "tiny", "attribute": "nope" } });
    let (status, body) = send(&app, "PUT", &path, Some(&publisher), &bad).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"], "bad_attribute");

    // The attribute and a style in one save.
    let style = json!({ "rules": [
        { "value": 0, "color": "#ff0000", "opacity": 1, "size": 4 },
        { "value": 50, "color": "#0000ff", "opacity": 1, "size": 8 },
    ] });
    let save = json!({
        "versionId": version,
        "hosted": { "layer": "tiny", "attribute": "value" },
        "style": style,
    });
    let (status, body) = send(&app, "PUT", &path, Some(&publisher), &save).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (_, form) = get(
        &app,
        &format!("/projects/P/views/{view}/edit"),
        Some(&publisher),
    )
    .await;
    let data = &form["view"]["data"];
    assert_eq!(
        data["attribute"],
        json!({ "name": "value", "type": "number" })
    );
    assert_eq!(data["geometry"]["type"], "point");
    assert_eq!(data["style"]["rules"][1]["color"], "#0000ff");
    assert_eq!(data["source"]["id"], up["sourceId"]);
    let _ = std::fs::remove_dir_all(&dir);
}

/// A made-up Float32 grid with a nodata corner (`fixtures/hosted/raster.sh`).
const TINY_TIF: &[u8] = include_bytes!("../../../fixtures/hosted/tiny.tif");

#[sqlx::test(migrations = "../../migrations")]
async fn a_geotiff_becomes_a_cog_and_a_raster_view(db: PgPool) {
    project(&db, "P", true).await;
    let p = user(&db, "pub@x.org").await;
    member(&db, "P", p, "publisher").await;
    let dir = std::env::temp_dir().join(format!("mapx-hosted-cog-{p}"));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("dir");
    let objects = Objects::memory();
    let uploads = Uploads::new(&dir, &common::database_url(&db))
        .expect("uploads")
        .with_objects(objects.clone(), 1_000_000);
    let app = app_with_hosted(db.clone(), uploads, Some(objects.clone()));
    let publisher = session(&db, p).await;

    let up = upload_file(&app, &publisher, "dem.tif", TINY_TIF).await;
    assert_eq!(up["state"], "done", "{up}");
    let view = up["viewId"].as_str().expect("a vr view");
    // The COG is stored, not the upload: one object, a TIFF.
    let keys = objects.memory_keys();
    assert_eq!(keys.len(), 1, "{keys:?}");
    assert_eq!(keys[0].rsplit_once('.').map(|(_, e)| e), Some("tif"));
    // No converted copy left beside the upload.
    let left: Vec<_> = std::fs::read_dir(&dir)
        .expect("dir")
        .filter_map(Result::ok)
        .filter(|e| e.file_name().to_string_lossy().contains(".cog."))
        .collect();
    assert!(left.is_empty());

    let (_, form) = get(
        &app,
        &format!("/projects/P/views/{view}/edit"),
        Some(&publisher),
    )
    .await;
    let data = &form["view"]["data"];
    assert_eq!(form["view"]["type"], "vr");
    assert_eq!(data["source"]["type"], "cog");
    assert_eq!(data["style"]["mode"], "continuous");
    assert_eq!(data["style"]["palette"], "viridis");
    // The bands of the COG come with the form (band picker, domain).
    assert_eq!(form["cog"]["bands"][0]["type"], "Float32");
    assert_eq!(form["cog"]["bands"][0]["nodata"], -9999.0);
    assert!(form["cog"]["bands"][0]["max"].as_f64().is_some());
    let counts = form["cog"]["bands"][0]["hist"]["counts"].as_array();
    assert!(
        counts.is_some_and(|c| !c.is_empty() && c.len() <= 64),
        "histogram"
    );
    let extent = &data["geometry"]["extent"];
    assert!(
        (extent["lng1"].as_f64().expect("lng1") - 6.0).abs() < 1e-6,
        "{extent}"
    );
    assert!(
        (extent["lat2"].as_f64().expect("lat2") - 47.0).abs() < 1e-6,
        "{extent}"
    );
    let (min, max) = (data["style"]["min"].as_f64(), data["style"]["max"].as_f64());
    assert!(matches!((min, max), (Some(a), Some(b)) if (0.0..b).contains(&a) && b <= 100.0));

    // Restyled: the style is replaced whole, a vector style refused.
    let version = form["view"]["versionId"].as_str().expect("version");
    let path = format!("/projects/P/views/{view}");
    let vector = json!({ "versionId": version, "style": { "rules": [] } });
    let (status, _) = send(&app, "PUT", &path, Some(&publisher), &vector).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    // The stored default is a whole style: the window sends it back changed.
    let mut style = data["style"].clone();
    style["mode"] = json!("hillshade");
    style["palette"] = json!("magma");
    style["fade"] = json!({ "low": 0.1, "high": 0 });
    style["hillshade"]["blend"] = json!(true);
    let save = json!({ "versionId": version, "style": style });
    let (status, body) = send(&app, "PUT", &path, Some(&publisher), &save).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (_, form) = get(
        &app,
        &format!("/projects/P/views/{view}/edit"),
        Some(&publisher),
    )
    .await;
    let stored = &form["view"]["data"]["style"];
    assert_eq!(stored["mode"], "hillshade");
    assert_eq!(stored["hillshade"]["blend"], true);
    assert_eq!(stored["palette"], "magma");
    assert_eq!(stored["fade"]["low"], 0.1);
    assert!(stored["nodata"].is_null());

    // Read through the route as any hosted file: a little-endian TIFF.
    let file = format!("/projects/P/views/{view}/file");
    let head = raw(&app, "GET", &file, &publisher, &[("range", "bytes=0-3")]).await;
    assert_eq!(head.status, StatusCode::PARTIAL_CONTENT);
    assert_eq!(&head.body[..2], b"II");
    let _ = std::fs::remove_dir_all(&dir);
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_tiff_without_coordinates_is_refused(db: PgPool) {
    project(&db, "P", true).await;
    let p = user(&db, "pub@x.org").await;
    member(&db, "P", p, "publisher").await;
    let dir = std::env::temp_dir().join(format!("mapx-hosted-bad-{p}"));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("dir");
    let objects = Objects::memory();
    let uploads = Uploads::new(&dir, &common::database_url(&db))
        .expect("uploads")
        .with_objects(objects.clone(), 1_000_000);
    let app = app_with_hosted(db.clone(), uploads, Some(objects.clone()));
    let publisher = session(&db, p).await;
    let up = upload_file(&app, &publisher, "junk.tif", b"not a tiff at all").await;
    assert_eq!(up["state"], "failed", "{up}");
    assert_eq!(up["error"]["code"], "not_raster", "{up}");
    assert!(objects.memory_keys().is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}
