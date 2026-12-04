// SPDX-License-Identifier: GPL-3.0-or-later
//! Uploads (docs/uploads.md): a resumable upload by a publisher, imported by
//! GDAL into the test database as a source and its view, in one transaction;
//! refusals, resume, failures that leave nothing behind.

mod common;

use std::path::{Path, PathBuf};
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use common::{app_with_uploads, call, database_url, get, member, project, send, session, user};
use http_body_util::BodyExt;
use mapx_api::upload::Uploads;
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

const POINTS: &str = r#"{"type":"FeatureCollection","features":[
 {"type":"Feature","properties":{"kind":"city","name":"Geneva","pop":200},"geometry":{"type":"Point","coordinates":[6.1,46.2]}},
 {"type":"Feature","properties":{"kind":"city","name":"Bern","pop":140},"geometry":{"type":"Point","coordinates":[7.4,46.9]}},
 {"type":"Feature","properties":{"kind":"glacier","name":"Aletsch","pop":null},"geometry":{"type":"Point","coordinates":[8.0,46.5]}},
 {"type":"Feature","properties":{"kind":"city","name":"Zurich","pop":420},"geometry":{"type":"Point","coordinates":[8.5,47.4]}}]}"#;

struct World {
    app: Router,
    db: PgPool,
    dir: PathBuf,
    publisher: String,
    other: String,
    member: String,
}

fn temp_dir() -> PathBuf {
    let mut b = [0u8; 8];
    getrandom::fill(&mut b).expect("random");
    let name = u64::from_le_bytes(b);
    let dir = std::env::temp_dir().join(format!("mapx-uploads-{name:016x}"));
    std::fs::create_dir_all(&dir).expect("dir");
    dir
}

async fn world(db: PgPool, max: u64) -> World {
    world_with(db, |u| u.with_max_bytes(max)).await
}

async fn world_with(db: PgPool, setup: impl FnOnce(Uploads) -> Uploads) -> World {
    project(&db, "P", true).await;
    let p = user(&db, "pub@x.org").await;
    let o = user(&db, "other@x.org").await;
    let m = user(&db, "member@x.org").await;
    member(&db, "P", p, "publisher").await;
    member(&db, "P", o, "publisher").await;
    member(&db, "P", m, "member").await;
    let dir = temp_dir();
    let uploads = setup(Uploads::new(&dir, &database_url(&db)).expect("uploads"));
    World {
        app: app_with_uploads(db.clone(), uploads),
        publisher: session(&db, p).await,
        other: session(&db, o).await,
        member: session(&db, m).await,
        db,
        dir,
    }
}

async fn patch(
    app: &Router,
    path: &str,
    cookie: &str,
    offset: i64,
    bytes: &[u8],
) -> (StatusCode, Value) {
    let req = Request::patch(path)
        .header(header::COOKIE, cookie)
        .header("upload-offset", offset.to_string())
        .header(header::CONTENT_TYPE, "application/offset+octet-stream")
        .body(Body::from(bytes.to_vec()))
        .expect("request");
    let res = app.clone().oneshot(req).await.expect("response");
    let status = res.status();
    let body = res.into_body().collect().await.expect("body").to_bytes();
    (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
}

/// Starts an upload of `bytes` as `filename` and sends it whole; its path.
async fn upload(w: &World, filename: &str, bytes: &[u8], extra: Value) -> String {
    let mut body = json!({ "filename": filename, "size": bytes.len() });
    for (k, v) in extra.as_object().expect("object") {
        body[k] = v.clone();
    }
    let (status, up) = send(
        &w.app,
        "POST",
        "/projects/P/uploads",
        Some(&w.publisher),
        &body,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{up}");
    let path = format!("/projects/P/uploads/{}", up["id"].as_str().expect("id"));
    let (status, up) = patch(&w.app, &path, &w.publisher, 0, bytes).await;
    assert_eq!(status, StatusCode::OK, "{up}");
    path
}

/// Waits for the import to end; the upload.
async fn ended(w: &World, path: &str) -> Value {
    for _ in 0..600 {
        let (status, up) = get(&w.app, path, Some(&w.publisher)).await;
        assert_eq!(status, StatusCode::OK, "{up}");
        if matches!(up["state"].as_str(), Some("done" | "failed")) {
            return up;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    panic!("the import did not end");
}

async fn staged(db: &PgPool) -> i64 {
    sqlx::query_scalar!(
        r#"select count(*) as "n!" from pg_tables where schemaname = 'upload_staging'"#
    )
    .fetch_one(db)
    .await
    .expect("count")
}

/// A file made by GDAL (test fixtures only).
fn gdal_file(dir: &Path, name: &str, args: &[&str]) -> Vec<u8> {
    let out = dir.join(name);
    let status = std::process::Command::new("ogr2ogr")
        .args(
            args.iter()
                .map(|a| a.replace("{out}", &out.to_string_lossy())),
        )
        .status()
        .expect("ogr2ogr");
    assert!(status.success());
    std::fs::read(&out).expect("fixture")
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_publisher_uploads_in_chunks_and_gets_a_source_and_its_view(db: PgPool) {
    let w = world(db, 1 << 20).await;
    let bytes = POINTS.as_bytes();
    let (status, up) = send(
        &w.app,
        "POST",
        "/projects/P/uploads",
        Some(&w.publisher),
        &json!({ "filename": "Swiss places.geojson", "size": bytes.len(), "language": "fr", "enableDownload": true }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(
        (up["state"].as_str(), up["offset"].as_i64()),
        (Some("receiving"), Some(0))
    );
    let path = format!("/projects/P/uploads/{}", up["id"].as_str().expect("id"));

    // Two chunks; a resend at the wrong offset is refused with the offset to resume from.
    let (status, up) = patch(&w.app, &path, &w.publisher, 0, &bytes[..100]).await;
    assert_eq!((status, up["offset"].as_i64()), (StatusCode::OK, Some(100)));
    let (status, refused) = patch(&w.app, &path, &w.publisher, 0, &bytes[..100]).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(refused["error"], "offset_mismatch");
    assert_eq!(refused["upload"]["offset"], 100);
    let (status, _) = patch(&w.app, &path, &w.publisher, 100, &bytes[100..]).await;
    assert_eq!(status, StatusCode::OK);

    let up = ended(&w, &path).await;
    assert_eq!(up["state"], "done", "{up}");
    assert_eq!(up["progress"], 100.0);
    let source = up["sourceId"].as_str().expect("source").to_owned();
    let view = up["viewId"].as_str().expect("view").to_owned();

    // The layer, read as the app reads it: the view's attribute table, four rows.
    let (status, table) = get(
        &w.app,
        &format!("/projects/P/views/{view}/table"),
        Some(&w.publisher),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{table}");
    assert_eq!(table["total"], 4, "{table}");
    let geom = sqlx::query!(
        r#"select type as "kind!", srid as "srid!" from geometry_columns
           where f_table_schema = 'layers' and f_table_name = $1 and f_geometry_column = 'geom'"#,
        source
    )
    .fetch_one(&w.db)
    .await
    .expect("geometry column");
    assert_eq!((geom.kind.as_str(), geom.srid), ("MULTIPOINT", 4326));
    assert_eq!(staged(&w.db).await, 0);

    // The source: publishers read and edit, download on, bbox and title.
    let s = sqlx::query!(
        r#"select type as "kind!", project_id, readers::text[] as "readers!", editor_groups::text[] as "editors!", services as "services!", data as "data!"
           from sources_current where source_id = $1"#,
        source
    )
    .fetch_one(&w.db)
    .await
    .expect("source");
    assert_eq!(
        (s.kind.as_str(), s.project_id.as_deref()),
        ("vector", Some("P"))
    );
    assert_eq!(
        (s.readers, s.editors),
        (vec!["publishers".to_owned()], vec!["publishers".to_owned()])
    );
    assert_eq!(s.services, vec!["mx_download".to_owned()]);
    assert_eq!(s.data["meta"]["text"]["title"]["fr"], "Swiss places");
    assert_eq!(s.data["meta"]["spatial"]["bbox"]["lng_min"], 6.1);

    // The view: in the uploader's list at once, editable, styled on `kind`, points, extent.
    let (status, list) = get(&w.app, "/projects/P/views", Some(&w.publisher)).await;
    assert_eq!(status, StatusCode::OK);
    let v = list["views"]
        .as_array()
        .expect("views")
        .iter()
        .find(|v| v["id"] == view.as_str())
        .expect("the new view")
        .clone();
    assert_eq!(v["type"], "vt");
    assert_eq!(v["editable"], true);
    assert_eq!(v["readers"], json!(["self"]));
    assert_eq!(v["data"]["title"]["fr"], "Swiss places");
    assert_eq!(v["data"]["abstract"]["fr"], "Swiss places.geojson");
    assert_eq!(
        v["data"]["attribute"],
        json!({ "name": "kind", "type": "string" })
    );
    assert_eq!(v["data"]["source"]["layerInfo"]["name"], source.as_str());
    assert_eq!(v["data"]["geometry"]["type"], "point");
    assert_eq!(v["data"]["geometry"]["extent"]["lat2"], 47.4);
    // Not in another user's list (readers: self).
    let (_, other) = get(&w.app, "/projects/P/views", Some(&w.other)).await;
    assert!(
        !other["views"]
            .as_array()
            .expect("views")
            .iter()
            .any(|v| v["id"] == view.as_str())
    );

    // Its file is gone.
    assert_eq!(std::fs::read_dir(&w.dir).expect("dir").count(), 0);
    // The list of the caller's uploads.
    let (_, mine) = get(&w.app, "/projects/P/uploads", Some(&w.publisher)).await;
    assert_eq!(mine["uploads"].as_array().map(Vec::len), Some(1));
    let (_, theirs) = get(&w.app, "/projects/P/uploads", Some(&w.other)).await;
    assert_eq!(theirs["uploads"].as_array().map(Vec::len), Some(0));
}

#[sqlx::test(migrations = "../../migrations")]
async fn only_publishers_and_only_their_own_uploads(db: PgPool) {
    let w = world(db, 1 << 20).await;
    let body = json!({ "filename": "a.geojson", "size": 10 });
    let (status, _) = send(
        &w.app,
        "POST",
        "/projects/P/uploads",
        Some(&w.member),
        &body,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = send(&w.app, "POST", "/projects/P/uploads", None, &body).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _) = send(
        &w.app,
        "POST",
        "/projects/NOPE/uploads",
        Some(&w.publisher),
        &body,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let (_, up) = send(
        &w.app,
        "POST",
        "/projects/P/uploads",
        Some(&w.publisher),
        &body,
    )
    .await;
    let path = format!("/projects/P/uploads/{}", up["id"].as_str().expect("id"));
    let (status, _) = get(&w.app, &path, Some(&w.other)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = patch(&w.app, &path, &w.other, 0, b"x").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = call(&w.app, "DELETE", &path, Some(&w.other)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[sqlx::test(migrations = "../../migrations")]
async fn refuses_formats_sizes_and_chunks_out_of_bounds(db: PgPool) {
    let w = world(db, 1000).await;
    let (status, r) = send(
        &w.app,
        "POST",
        "/projects/P/uploads",
        Some(&w.publisher),
        &json!({ "filename": "a.shp", "size": 10, "sourceSrs": -1 }),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        r["fields"],
        json!({ "filename": "unsupported_format", "sourceSrs": "invalid" })
    );
    let (status, r) = send(
        &w.app,
        "POST",
        "/projects/P/uploads",
        Some(&w.publisher),
        &json!({ "filename": "a.gpkg", "size": 1001 }),
    )
    .await;
    assert_eq!(
        (status, r["error"].as_str()),
        (StatusCode::PAYLOAD_TOO_LARGE, Some("too_large"))
    );

    let (_, up) = send(
        &w.app,
        "POST",
        "/projects/P/uploads",
        Some(&w.publisher),
        &json!({ "filename": "a.geojson", "size": 10 }),
    )
    .await;
    let path = format!("/projects/P/uploads/{}", up["id"].as_str().expect("id"));
    // More than announced: refused, nothing kept.
    let (status, _) = patch(&w.app, &path, &w.publisher, 0, b"0123456789AB").await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    let (_, up) = get(&w.app, &path, Some(&w.publisher)).await;
    assert_eq!(up["offset"], 0);
    // No offset header.
    let req = Request::patch(&path)
        .header(header::COOKIE, &w.publisher)
        .body(Body::from("x"))
        .expect("req");
    let res = w.app.clone().oneshot(req).await.expect("res");
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    // Canceled: removed, and no more bytes.
    let (status, _) = call(&w.app, "DELETE", &path, Some(&w.publisher)).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(std::fs::read_dir(&w.dir).expect("dir").count(), 0);
    let (status, r) = patch(&w.app, &path, &w.publisher, 0, b"x").await;
    assert_eq!(
        (status, r["error"].as_str()),
        (StatusCode::CONFLICT, Some("not_receiving"))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_csv_becomes_a_tabular_source_without_view(db: PgPool) {
    let w = world(db, 1 << 20).await;
    let path = upload(&w, "stats.csv", b"code,value\nCH,1.5\nFR,2.5\n", json!({})).await;
    let up = ended(&w, &path).await;
    assert_eq!(up["state"], "done", "{up}");
    assert!(up["viewId"].is_null());
    let kind = sqlx::query_scalar!(
        "select type from sources where id = $1",
        up["sourceId"].as_str()
    )
    .fetch_one(&w.db)
    .await
    .expect("source");
    assert_eq!(kind, "tabular");
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_file_without_coordinate_system_needs_its_epsg_code(db: PgPool) {
    let w = world(db, 1 << 20).await;
    std::fs::write(
        w.dir.join("pts.csv"),
        "x,y,name\n2600000,1200000,a\n2610000,1210000,b\n",
    )
    .expect("csv");
    let csv = w.dir.join("pts.csv").to_string_lossy().into_owned();
    let gpkg = gdal_file(
        &w.dir,
        "nocrs.gpkg",
        &[
            "-f",
            "GPKG",
            "{out}",
            &csv,
            "-oo",
            "X_POSSIBLE_NAMES=x",
            "-oo",
            "Y_POSSIBLE_NAMES=y",
        ],
    );
    std::fs::remove_file(w.dir.join("pts.csv")).expect("rm");
    std::fs::remove_file(w.dir.join("nocrs.gpkg")).expect("rm");

    let path = upload(&w, "pts.gpkg", &gpkg, json!({})).await;
    let up = ended(&w, &path).await;
    assert_eq!(
        (up["state"].as_str(), up["error"]["code"].as_str()),
        (Some("failed"), Some("no_crs")),
        "{up}"
    );
    assert!(up["sourceId"].is_null());

    // Swiss LV95 given: reprojected to WGS 84.
    let path = upload(&w, "pts.gpkg", &gpkg, json!({ "sourceSrs": 2056 })).await;
    let up = ended(&w, &path).await;
    assert_eq!(up["state"], "done", "{up}");
    let bbox = sqlx::query_scalar!(
        "select data -> 'meta' -> 'spatial' -> 'bbox' from sources_current where source_id = $1",
        up["sourceId"].as_str()
    )
    .fetch_one(&w.db)
    .await
    .expect("bbox")
    .expect("bbox set");
    let lng = bbox["lng_min"].as_f64().expect("lng");
    assert!((7.0..8.0).contains(&lng), "{bbox}");
}

#[sqlx::test(migrations = "../../migrations")]
async fn only_the_first_layer_is_read_and_the_others_are_told(db: PgPool) {
    let w = world(db, 1 << 20).await;
    std::fs::write(w.dir.join("p.geojson"), POINTS).expect("geojson");
    let src = w.dir.join("p.geojson").to_string_lossy().into_owned();
    gdal_file(
        &w.dir,
        "two.gpkg",
        &["-f", "GPKG", "{out}", &src, "-nln", "first"],
    );
    let two = gdal_file(
        &w.dir,
        "two.gpkg",
        &["-update", "{out}", &src, "-nln", "second"],
    );
    std::fs::remove_file(w.dir.join("p.geojson")).expect("rm");
    std::fs::remove_file(w.dir.join("two.gpkg")).expect("rm");

    let path = upload(&w, "two.gpkg", &two, json!({ "title": "Two layers" })).await;
    let up = ended(&w, &path).await;
    assert_eq!(up["state"], "done", "{up}");
    assert_eq!(
        up["messages"],
        json!([{ "level": "warning", "code": "layers_ignored", "names": ["second"] }])
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_broken_file_fails_and_leaves_nothing(db: PgPool) {
    let w = world(db, 1 << 20).await;
    let path = upload(&w, "broken.geojson", b"{ not json", json!({})).await;
    let up = ended(&w, &path).await;
    assert_eq!(
        (up["state"].as_str(), up["error"]["code"].as_str()),
        (Some("failed"), Some("no_layer")),
        "{up}"
    );
    let empty = upload(
        &w,
        "empty.geojson",
        br#"{"type":"FeatureCollection","features":[]}"#,
        json!({}),
    )
    .await;
    let up = ended(&w, &empty).await;
    assert_eq!(up["error"]["code"], "no_layer", "{up}");
    assert_eq!(staged(&w.db).await, 0);
    let sources: i64 = sqlx::query_scalar!(r#"select count(*) as "n!" from sources"#)
        .fetch_one(&w.db)
        .await
        .expect("count");
    assert_eq!(sources, 0);
    assert_eq!(std::fs::read_dir(&w.dir).expect("dir").count(), 0);
}

#[sqlx::test(migrations = "../../migrations")]
async fn active_uploads_are_bounded_per_user_and_together(db: PgPool) {
    let w = world_with(db, |u| u.with_quotas(2, 100)).await;
    let start = |cookie: String, size: i64| {
        let app = w.app.clone();
        async move {
            send(
                &app,
                "POST",
                "/projects/P/uploads",
                Some(&cookie),
                &json!({ "filename": "a.geojson", "size": size }),
            )
            .await
        }
    };
    assert_eq!(start(w.publisher.clone(), 40).await.0, StatusCode::CREATED);
    assert_eq!(start(w.publisher.clone(), 40).await.0, StatusCode::CREATED);
    let (status, r) = start(w.publisher.clone(), 1).await;
    assert_eq!(
        (status, r["error"].as_str()),
        (StatusCode::TOO_MANY_REQUESTS, Some("too_many_uploads"))
    );
    // Together: 80 of 100 bytes held.
    let (status, r) = start(w.other.clone(), 21).await;
    assert_eq!(
        (status, r["error"].as_str()),
        (StatusCode::INSUFFICIENT_STORAGE, Some("storage_full"))
    );
    assert_eq!(start(w.other.clone(), 20).await.0, StatusCode::CREATED);
    // A refused start leaves no file: two of the publisher's and one of the other's.
    assert_eq!(std::fs::read_dir(&w.dir).expect("dir").count(), 3);
}

#[sqlx::test(migrations = "../../migrations")]
async fn one_writer_at_a_time(db: PgPool) {
    let w = world(db, 1 << 20).await;
    let (_, up) = send(
        &w.app,
        "POST",
        "/projects/P/uploads",
        Some(&w.publisher),
        &json!({ "filename": "a.geojson", "size": 10 }),
    )
    .await;
    let id = up["id"].as_str().expect("id").to_owned();
    let path = format!("/projects/P/uploads/{id}");
    // Another request (or API instance) holds the lease.
    sqlx::query!(
        "update uploads set lease_until = now() + interval '1 minute' where id = $1",
        id
    )
    .execute(&w.db)
    .await
    .expect("lease");
    let (status, r) = patch(&w.app, &path, &w.publisher, 0, b"0123456789").await;
    assert_eq!(
        (status, r["error"].as_str()),
        (StatusCode::CONFLICT, Some("busy"))
    );
    // Not even told to another user.
    let (status, _) = patch(&w.app, &path, &w.other, 0, b"x").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    // An expired lease is taken over.
    sqlx::query!(
        "update uploads set lease_until = now() - interval '1 second' where id = $1",
        id
    )
    .execute(&w.db)
    .await
    .expect("lease");
    let (status, r) = patch(&w.app, &path, &w.publisher, 0, b"01234").await;
    assert_eq!((status, r["offset"].as_i64()), (StatusCode::OK, Some(5)));
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_kind_comes_from_the_layer_and_unsupported_content_is_refused(db: PgPool) {
    let w = world_with(db, |u| u.with_max_features(3)).await;
    // A zipped CSV: tabular, as a plain one.
    std::fs::write(w.dir.join("t.csv"), "code,value\nCH,1\nFR,2\n").expect("csv");
    let csv = w.dir.join("t.csv").to_string_lossy().into_owned();
    let zip = gdal_file(&w.dir, "t.zip", &["-f", "CSV", "/vsizip/{out}/t.csv", &csv]);
    std::fs::remove_file(w.dir.join("t.csv")).expect("rm");
    std::fs::remove_file(w.dir.join("t.zip")).expect("rm");
    let up = ended(&w, &upload(&w, "t.zip", &zip, json!({})).await).await;
    assert_eq!(up["state"], "done", "{up}");
    assert!(up["viewId"].is_null());

    // Geometry collections only: no point, line or polygon to draw.
    let gc = r#"{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"k":"a"},
        "geometry":{"type":"GeometryCollection","geometries":[{"type":"Point","coordinates":[1,2]},
        {"type":"LineString","coordinates":[[0,0],[1,1]]}]}}]}"#;
    let up = ended(
        &w,
        &upload(&w, "gc.geojson", gc.as_bytes(), json!({})).await,
    )
    .await;
    assert_eq!(up["error"]["code"], "no_geometry", "{up}");

    // More features than allowed.
    let up = ended(
        &w,
        &upload(&w, "four.geojson", POINTS.as_bytes(), json!({})).await,
    )
    .await;
    assert_eq!(up["error"]["code"], "too_many_features", "{up}");

    // A file that points at another one (a VRT named as GeoJSON) is not opened.
    let vrt = format!(
        r#"<OGRVRTDataSource><OGRVRTLayer name="x"><SrcDataSource>{}</SrcDataSource></OGRVRTLayer></OGRVRTDataSource>"#,
        w.dir.join("nothing.gpkg").display()
    );
    let up = ended(
        &w,
        &upload(&w, "vrt.geojson", vrt.as_bytes(), json!({})).await,
    )
    .await;
    assert_eq!(up["error"]["code"], "no_layer", "{up}");
    assert_eq!(staged(&w.db).await, 0);
}

#[sqlx::test(migrations = "../../migrations")]
async fn recovery_ends_imports_cut_by_a_restart(db: PgPool) {
    let w = world(db, 1 << 20).await;
    let (_, up) = send(
        &w.app,
        "POST",
        "/projects/P/uploads",
        Some(&w.publisher),
        &json!({ "filename": "a.geojson", "size": 10 }),
    )
    .await;
    let id = up["id"].as_str().expect("id").to_owned();
    sqlx::query!(
        "update uploads set state = 'importing', received = size where id = $1",
        id
    )
    .execute(&w.db)
    .await
    .expect("importing");
    sqlx::raw_sql("create table upload_staging.mx_aaaaa_bbbbb_ccccc_ddddd_eeeee (gid serial)")
        .execute(&w.db)
        .await
        .expect("staged");
    Uploads::new(&w.dir, &database_url(&w.db))
        .expect("uploads")
        .recover(&w.db)
        .await
        .expect("recover");
    let (_, up) = get(
        &w.app,
        &format!("/projects/P/uploads/{id}"),
        Some(&w.publisher),
    )
    .await;
    assert_eq!(
        (up["state"].as_str(), up["error"]["code"].as_str()),
        (Some("failed"), Some("interrupted"))
    );
    assert_eq!(staged(&w.db).await, 0);
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_chunk_being_written_is_neither_canceled_nor_expired(db: PgPool) {
    let w = world(db, 1 << 20).await;
    let (_, up) = send(
        &w.app,
        "POST",
        "/projects/P/uploads",
        Some(&w.publisher),
        &json!({ "filename": "a.geojson", "size": 10 }),
    )
    .await;
    let id = up["id"].as_str().expect("id").to_owned();
    let path = format!("/projects/P/uploads/{id}");
    // Leased, and idle for more than a day.
    sqlx::query!(
        "update uploads set lease_until = now() + interval '1 minute', lease_token = 't',
                updated_at = now() - interval '25 hours' where id = $1",
        id
    )
    .execute(&w.db)
    .await
    .expect("lease");
    let (status, r) = call(&w.app, "DELETE", &path, Some(&w.publisher)).await;
    assert_eq!(
        (status, r["error"].as_str()),
        (StatusCode::CONFLICT, Some("busy"))
    );
    let canceled = sqlx::query_scalar!(
        "update uploads set state = 'canceled' where state = 'receiving'
           and updated_at < now() - interval '24 hours' and (lease_until is null or lease_until < now())
         returning id"
    )
    .fetch_optional(&w.db)
    .await
    .expect("expiry rule");
    assert!(canceled.is_none(), "the expiry rule spares a live lease");
    let (_, up) = get(&w.app, &path, Some(&w.publisher)).await;
    assert_eq!(up["state"], "receiving");
}

#[sqlx::test(migrations = "../../migrations")]
async fn conversion_stops_past_the_database_bytes_allowed(db: PgPool) {
    let w = world_with(db, |u| u.with_max_table_bytes(1)).await;
    let up = ended(
        &w,
        &upload(&w, "p.geojson", POINTS.as_bytes(), json!({})).await,
    )
    .await;
    assert_eq!(
        (up["state"].as_str(), up["error"]["code"].as_str()),
        (Some("failed"), Some("too_large")),
        "{up}"
    );
    assert_eq!(staged(&w.db).await, 0);
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_view_can_be_left_out_or_given_its_attribute(db: PgPool) {
    let w = world(db, 1 << 20).await;
    // No view asked: the source alone.
    let up = ended(
        &w,
        &upload(
            &w,
            "a.geojson",
            POINTS.as_bytes(),
            json!({ "createView": false }),
        )
        .await,
    )
    .await;
    assert_eq!(up["state"], "done", "{up}");
    assert!(up["viewId"].is_null());
    assert!(up["sourceId"].is_string());
    // The attribute asked for, named as in the file.
    let up = ended(
        &w,
        &upload(
            &w,
            "b.geojson",
            POINTS.as_bytes(),
            json!({ "attribute": "pop" }),
        )
        .await,
    )
    .await;
    let attr = sqlx::query_scalar!(
        "select data -> 'attribute' from views_current where view_id = $1",
        up["viewId"].as_str()
    )
    .fetch_one(&w.db)
    .await
    .expect("view")
    .expect("attribute");
    assert_eq!(attr, json!({ "name": "pop", "type": "number" }));
    // One the file does not have: picked by the server, and said.
    let up = ended(
        &w,
        &upload(
            &w,
            "c.geojson",
            POINTS.as_bytes(),
            json!({ "attribute": "Nope" }),
        )
        .await,
    )
    .await;
    assert_eq!(up["state"], "done", "{up}");
    assert_eq!(
        up["messages"],
        json!([{ "level": "warning", "code": "attribute_missing", "name": "Nope" }])
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn epsg_codes_are_found_by_code_or_name(db: PgPool) {
    let w = world(db, 1 << 20).await;
    let (status, r) = get(&w.app, "/epsg?q=2056", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        r["codes"][0],
        json!({ "srid": 2056, "name": "CH1903+ / LV95" })
    );
    let (_, r) = get(&w.app, "/epsg?q=lv95", None).await;
    assert!(
        r["codes"]
            .as_array()
            .expect("codes")
            .iter()
            .any(|c| c["srid"] == 2056)
    );
    let (_, r) = get(&w.app, "/epsg", None).await;
    assert_eq!(r["codes"][0]["srid"], 4326);
    assert_eq!(r["codes"].as_array().map(Vec::len), Some(20));
    // A pattern character is a character.
    let (_, r) = get(&w.app, "/epsg?q=%25", None).await;
    assert!(
        r["codes"]
            .as_array()
            .expect("codes")
            .iter()
            .all(|c| c["name"].as_str().is_some_and(|n| n.contains('%')))
    );
}

/// A `PMTiles` v3 archive of `size` bytes: a valid header, zeros after (docs/hosted.md).
fn pmtiles(size: usize) -> Vec<u8> {
    let mut b = vec![0u8; size];
    b[0..7].copy_from_slice(b"PMTiles");
    b[7] = 3;
    let mut put = |at: usize, v: u64| b[at..at + 8].copy_from_slice(&v.to_le_bytes());
    put(8, 127);
    put(16, 10);
    put(24, 137);
    put(32, 10);
    put(40, 147);
    put(48, 0);
    put(56, 147);
    put(64, (size - 147) as u64);
    b[99] = 1;
    b[101] = 14;
    for (at, deg) in [(102, 6_i32), (106, 46), (110, 7), (114, 47)] {
        b[at..at + 4].copy_from_slice(&(deg * 10_000_000).to_le_bytes());
    }
    b
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_pmtiles_file_goes_to_the_object_store_as_a_source(db: PgPool) {
    let objects = mapx_api::hosted::Objects::memory();
    let store = objects.clone();
    let w = world_with(db, |u| {
        u.with_max_bytes(100).with_objects(objects, 1_000_000)
    })
    .await;
    // Past the vector limit (100 bytes), within the hosted one.
    let bytes = pmtiles(5_000);
    let path = upload(
        &w,
        "Lakes.pmtiles",
        &bytes,
        json!({ "title": "Lakes", "createView": false }),
    )
    .await;
    let up = ended(&w, &path).await;
    assert_eq!(up["state"], "done", "{up}");
    assert!(up["viewId"].is_null());
    let source = up["sourceId"].as_str().expect("source");
    let row = sqlx::query!(
        r#"select type as "type!", data as "data!" from sources_current where source_id = $1"#,
        source
    )
    .fetch_one(&w.db)
    .await
    .expect("source");
    assert_eq!(row.r#type, "pmtiles");
    assert_eq!(row.data["meta"]["text"]["title"], json!({ "en": "Lakes" }));
    assert_eq!(row.data["pmtiles"]["tileType"], "mvt");
    assert_eq!(row.data["file"]["size"], 5_000);
    let key = row.data["file"]["key"].as_str().expect("key");
    assert!(key.starts_with(&format!("sources/{source}/")) && key.ends_with(".pmtiles"));
    assert_eq!(store.memory_keys(), [key.to_owned()]);
    assert_eq!(
        store.read(key, 0, 6).await.expect("read").as_deref(),
        Some(&b"PMTiles"[..])
    );
    let _ = std::fs::remove_dir_all(&w.dir);
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_file_that_is_not_pmtiles_fails_and_leaves_nothing(db: PgPool) {
    let objects = mapx_api::hosted::Objects::memory();
    let store = objects.clone();
    let w = world_with(db, |u| u.with_objects(objects, 1_000_000)).await;
    let path = upload(&w, "fake.pmtiles", &[7u8; 500], json!({})).await;
    let up = ended(&w, &path).await;
    assert_eq!(up["state"], "failed");
    assert_eq!(up["error"]["code"], "not_pmtiles");
    assert!(store.memory_keys().is_empty());
    let sources = sqlx::query_scalar!(r#"select count(*) as "n!" from sources"#)
        .fetch_one(&w.db)
        .await
        .expect("count");
    assert_eq!(sources, 0);
    let _ = std::fs::remove_dir_all(&w.dir);
}

#[sqlx::test(migrations = "../../migrations")]
async fn without_an_object_store_pmtiles_are_refused(db: PgPool) {
    let w = world(db, 1_000_000).await;
    let (status, body) = send(
        &w.app,
        "POST",
        "/projects/P/uploads",
        Some(&w.publisher),
        &json!({ "filename": "a.pmtiles", "size": 10 }),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["fields"]["filename"], "unsupported_format");
    let _ = std::fs::remove_dir_all(&w.dir);
}

#[sqlx::test(migrations = "../../migrations")]
async fn spatial_layer_without_user_attributes_falls_back_to_gid(db: PgPool) {
    // Drawn & exported layers often have only geometries (no properties, or only gid).
    sqlx::raw_sql(
        "create table upload_staging.mx_gid01_bbbbb_ccccc_ddddd_eeeee (
             gid serial primary key,
             geom geometry(MultiPolygon, 4326)
         );
         insert into upload_staging.mx_gid01_bbbbb_ccccc_ddddd_eeeee (geom)
         values (ST_Multi(ST_GeomFromText('POLYGON((6 46, 7 46, 7 47, 6 47, 6 46))', 4326)));",
    )
    .execute(&db)
    .await
    .expect("staged spatial");
    let published: Value = sqlx::query_scalar!(
        r#"select mapx_upload_publish($1, false, 1000, null) as "v!""#,
        "mx_gid01_bbbbb_ccccc_ddddd_eeeee"
    )
    .fetch_one(&db)
    .await
    .expect("publish spatial");
    assert_eq!(
        published["attribute"],
        json!({ "name": "gid", "type": "number" })
    );
    assert_eq!(published["geometry"], json!("polygon"));

    // Tabular uploads with no user columns still fail with `no_attribute`.
    sqlx::raw_sql(
        "create table upload_staging.mx_gid02_bbbbb_ccccc_ddddd_eeeee (gid serial primary key);
         insert into upload_staging.mx_gid02_bbbbb_ccccc_ddddd_eeeee default values;",
    )
    .execute(&db)
    .await
    .expect("staged tabular");
    let err = sqlx::query_scalar!(
        r#"select mapx_upload_publish($1, true, 1000, null) as "v!""#,
        "mx_gid02_bbbbb_ccccc_ddddd_eeeee"
    )
    .fetch_one(&db)
    .await
    .expect_err("tabular without attributes must fail");
    let db_err = err.as_database_error().expect("db error");
    assert_eq!(db_err.code().as_deref(), Some("MX001"));
    assert_eq!(db_err.message(), "no_attribute");
}
