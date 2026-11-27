// SPDX-License-Identifier: GPL-3.0-or-later
//! Vector tiles of a view (docs/views.md, "Tiles"): PostGIS builds the tile
//! of the view's source with the view's attributes only, for callers who
//! read the view in the project.

mod common;

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use common::{app, member, project, session, user};
use http_body_util::BodyExt;
use serde_json::json;
use sqlx::PgPool;
use tower::ServiceExt;

/// A table of points (Geneva, and one far away) with a public and a secret column.
async fn layer(db: &PgPool) {
    // Fixture DDL with fixed names (test code only).
    sqlx::raw_sql(
        "create table layers.mx_src_pts (gid serial primary key, name text, pop integer,
                                         secret text, born date, geom geometry(Point, 4326));
         insert into layers.mx_src_pts (name, pop, secret, born, geom) values
           ('Geneva', 200000, 'hidden', '1900-01-01', ST_SetSRID(ST_MakePoint(6.14, 46.2), 4326)),
           ('Far', 1, 'hidden', null, ST_SetSRID(ST_MakePoint(-120, -40), 4326));",
    )
    .execute(db)
    .await
    .expect("layer");
}

async fn view(db: &PgPool, id: &str, project: &str, readers: &[&str], data: serde_json::Value) {
    sqlx::query!("insert into views (id, type) values ($1, 'vt')", id)
        .execute(db)
        .await
        .expect("view");
    let readers: Vec<String> = readers.iter().map(|s| (*s).to_owned()).collect();
    sqlx::query!(
        "insert into view_versions (view_id, type, project_id, readers, data) values ($1, 'vt', $2, $3::text[], $4)",
        id,
        project,
        &readers,
        data
    )
    .execute(db)
    .await
    .expect("version");
}

async fn fetch(
    app: &Router,
    path: &str,
    cookie: Option<&str>,
) -> (StatusCode, Option<String>, Vec<u8>) {
    let mut req = Request::builder().uri(path);
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    let res = app
        .clone()
        .oneshot(req.body(Body::empty()).expect("request"))
        .await
        .expect("response");
    let status = res.status();
    let kind = res
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    if status.is_success() {
        assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store", "{path}");
    }
    let bytes = res
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes()
        .to_vec();
    (status, kind, bytes)
}

fn has(bytes: &[u8], text: &str) -> bool {
    bytes.windows(text.len()).any(|w| w == text.as_bytes())
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_tile_carries_the_view_attributes_only(db: PgPool) {
    project(&db, "P", true).await;
    layer(&db).await;
    let source = json!({ "source": { "layerInfo": { "name": "mx_src_pts" } },
                         "attribute": { "name": "pop", "names": ["pop", "name", "born", "nope"] } });
    view(&db, "V_PTS", "P", &["public"], source).await;
    let app = app(db);

    let (status, kind, tile) = fetch(&app, "/projects/P/views/V_PTS/tiles/0/0/0", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(kind.as_deref(), Some("application/vnd.mapbox-vector-tile"));
    assert!(has(&tile, "V_PTS"), "layer named after the view");
    for key in ["pop", "name", "born", "Geneva", "1900-01-01"] {
        assert!(has(&tile, key), "{key}");
    }
    assert!(
        !has(&tile, "secret") && !has(&tile, "hidden"),
        "only the view's attributes"
    );

    // Zoom 4 over Geneva: one feature; over the open sea, an empty tile.
    let (status, _, geneva) = fetch(&app, "/projects/P/views/V_PTS/tiles/4/8/5.mvt", None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(has(&geneva, "Geneva") && !has(&geneva, "Far"));
    assert_eq!(
        fetch(&app, "/projects/P/views/V_PTS/tiles/4/0/0", None)
            .await
            .0,
        StatusCode::NO_CONTENT
    );
    for bad in [
        "/projects/P/views/V_PTS/tiles/23/0/0",
        "/projects/P/views/V_PTS/tiles/1/2/0",
        "/projects/P/views/V_PTS/tiles/1/0/x",
    ] {
        assert_eq!(
            fetch(&app, bad, None).await.0,
            StatusCode::BAD_REQUEST,
            "{bad}"
        );
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn tiles_follow_the_read_rules_of_the_view(db: PgPool) {
    project(&db, "P", true).await;
    layer(&db).await;
    let data = json!({ "source": { "layerInfo": { "name": "mx_src_pts" } }, "attribute": { "name": "pop" } });
    view(&db, "V_MEMBERS", "P", &["members"], data.clone()).await;
    view(
        &db,
        "V_NOSRC",
        "P",
        &["public"],
        json!({ "attribute": { "name": "pop" } }),
    )
    .await;
    let m = user(&db, "member@mapx.test").await;
    member(&db, "P", m, "member").await;
    let cookie = session(&db, m).await;
    let app = app(db);
    let path = "/projects/P/views/V_MEMBERS/tiles/0/0/0";
    assert_eq!(
        fetch(&app, path, None).await.0,
        StatusCode::NOT_FOUND,
        "a guest does not read it"
    );
    let (status, _, tile) = fetch(&app, path, Some(&cookie)).await;
    assert_eq!(status, StatusCode::OK);
    assert!(has(&tile, "pop"));
    assert_eq!(
        fetch(&app, "/projects/P/views/V_NOSRC/tiles/0/0/0", None)
            .await
            .0,
        StatusCode::NOT_FOUND,
        "no source"
    );
    assert_eq!(
        fetch(
            &app,
            "/projects/NOPE/views/V_MEMBERS/tiles/0/0/0",
            Some(&cookie)
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_view_of_another_project_is_tiled_where_it_is_shown_or_from_the_catalog(db: PgPool) {
    project(&db, "P", true).await;
    // Q private: its public view is not in the catalog.
    project(&db, "Q", false).await;
    project(&db, "R", true).await;
    layer(&db).await;
    let data = json!({ "source": { "layerInfo": { "name": "mx_src_pts" } }, "attribute": { "name": "pop" } });
    view(&db, "V_Q", "Q", &["public"], data.clone()).await;
    view(&db, "V_R", "R", &["public"], data).await;
    let app = app(db.clone());
    // A view of the catalog (public, in public R): tiled in P too, a temporary view.
    assert_eq!(
        fetch(&app, "/projects/P/views/V_R/tiles/0/0/0", None)
            .await
            .0,
        StatusCode::OK
    );
    // Not in the catalog: only where it is shown.
    assert_eq!(
        fetch(&app, "/projects/P/views/V_Q/tiles/0/0/0", None)
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    sqlx::query!(
        "insert into project_external_views (project_id, view_id, position) values ('P', 'V_Q', 0)"
    )
    .execute(&db)
    .await
    .expect("external");
    assert_eq!(
        fetch(&app, "/projects/P/views/V_Q/tiles/0/0/0", None)
            .await
            .0,
        StatusCode::OK
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn masks_projections_ids_and_tile_edges(db: PgPool) {
    project(&db, "P", true).await;
    // Fixture DDL with fixed names (test code only).
    sqlx::raw_sql(
        "create table layers.mx_src_merc (gid text, name text, geom geometry(Point, 3857));
         insert into layers.mx_src_merc values ('a', 'Merc', ST_Transform(ST_SetSRID(ST_MakePoint(6.14, 46.2), 4326), 3857));
         create table layers.mx_src_zero (gid integer, name text, geom geometry);
         insert into layers.mx_src_zero values (1, 'Zero', ST_MakePoint(6.14, 46.2));
         create table layers.mx_src_edge (gid integer, name text, geom geometry(Point, 4326));
         insert into layers.mx_src_edge values (1, 'Edge', ST_SetSRID(ST_MakePoint(-0.5, 46), 4326));
         create table layers.mx_src_area (gid integer, name text, geom geometry(Polygon, 4326));
         insert into layers.mx_src_area values
           (1, 'Inside', ST_MakeEnvelope(6, 46, 7, 47, 4326)),
           (2, 'Outside', ST_MakeEnvelope(-60, -30, -59, -29, 4326));
         create table layers.mx_src_mask (gid integer, geom geometry(Polygon, 4326));
         insert into layers.mx_src_mask values (1, ST_MakeEnvelope(0, 40, 20, 50, 4326));",
    )
    .execute(&db)
    .await
    .expect("layers");
    let src = |id: &str| json!({ "source": { "layerInfo": { "name": id } }, "attribute": { "name": "name", "names": ["gid"] } });
    view(&db, "V_MERC", "P", &["public"], src("mx_src_merc")).await;
    view(&db, "V_ZERO", "P", &["public"], src("mx_src_zero")).await;
    view(&db, "V_EDGE", "P", &["public"], src("mx_src_edge")).await;
    view(
        &db,
        "V_MASKED",
        "P",
        &["public"],
        json!({ "source": { "layerInfo": { "name": "mx_src_area", "maskName": "mx_src_mask" } }, "attribute": { "name": "name" } }),
    )
    .await;
    let app = app(db);
    // The same place in 3857 and in SRID 0, at zoom 4; a text gid stays a plain attribute.
    for (v, name) in [("V_MERC", "Merc"), ("V_ZERO", "Zero")] {
        let (status, _, tile) =
            fetch(&app, &format!("/projects/P/views/{v}/tiles/4/8/5"), None).await;
        assert_eq!(status, StatusCode::OK, "{v}");
        assert!(has(&tile, name), "{v}");
    }
    // Just west of the meridian: in the buffer of the tile east of it.
    let (status, _, tile) = fetch(&app, "/projects/P/views/V_EDGE/tiles/1/1/0", None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(has(&tile, "Edge"));
    // The mask keeps what it covers.
    let (_, _, tile) = fetch(&app, "/projects/P/views/V_MASKED/tiles/0/0/0", None).await;
    assert!(has(&tile, "Inside") && !has(&tile, "Outside"));
    // Its extent: the features in the mask only.
    assert_eq!(
        common::get(&app, "/projects/P/views/V_MASKED/extent", None)
            .await
            .1,
        json!({ "extent": [6.0, 46.0, 7.0, 47.0] })
    );
    // Its summary: the values in the mask only.
    assert_eq!(
        common::get(&app, "/projects/P/views/V_MASKED/summary", None)
            .await
            .1,
        json!({ "attribute": { "name": "name", "kind": "text", "values": [{ "value": "Inside", "count": 1 }], "truncated": false }, "time": null })
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_view_extent_is_stored_or_read_from_its_source(db: PgPool) {
    project(&db, "P", true).await;
    layer(&db).await;
    view(
        &db,
        "V_STORED",
        "P",
        &["public"],
        json!({ "geometry": { "extent": { "lng1": 5.9, "lat1": 45.8, "lng2": 10.5, "lat2": 47.8 } } }),
    )
    .await;
    view(
        &db,
        "V_SOURCE",
        "P",
        &["public"],
        json!({ "source": { "layerInfo": { "name": "mx_src_pts" } } }),
    )
    .await;
    view(&db, "V_NONE", "P", &["public"], json!({})).await;
    // A raster view whose source metadata has a box.
    sqlx::query!("insert into sources (id, type) values ('mx_meta', 'external')")
        .execute(&db)
        .await
        .expect("source");
    sqlx::query!(
        r#"insert into source_versions (source_id, type, data)
           values ('mx_meta', 'external', '{"meta": {"spatial": {"bbox": {"lng_min": -10, "lat_min": 35, "lng_max": 30, "lat_max": 60}}}}')"#
    )
    .execute(&db)
    .await
    .expect("meta");
    sqlx::query!("insert into views (id, type) values ('V_RASTER', 'rt')")
        .execute(&db)
        .await
        .expect("view");
    sqlx::query!(
        r#"insert into view_versions (view_id, type, project_id, readers, data)
           values ('V_RASTER', 'rt', 'P', '{public}', '{"source": {"metadataId": "mx_meta"}}')"#
    )
    .execute(&db)
    .await
    .expect("raster");
    view(&db, "V_HIDDEN", "P", &["members"], json!({})).await;
    let app = app(db);
    let (status, stored) = common::get(&app, "/projects/P/views/V_STORED/extent", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(stored, json!({ "extent": [5.9, 45.8, 10.5, 47.8] }));
    let (status, source) = common::get(&app, "/projects/P/views/V_SOURCE/extent", None).await;
    assert_eq!(status, StatusCode::OK);
    let e = source["extent"].as_array().expect("extent");
    let got: Vec<f64> = e.iter().map(|v| v.as_f64().expect("number")).collect();
    for (g, want) in got.iter().zip([-120.0, -40.0, 6.14, 46.2]) {
        assert!((g - want).abs() < 1e-6, "the two points: {got:?}");
    }
    assert_eq!(
        common::get(&app, "/projects/P/views/V_RASTER/extent", None)
            .await
            .1,
        json!({ "extent": [-10.0, 35.0, 30.0, 60.0] })
    );
    assert_eq!(
        common::get(&app, "/projects/P/views/V_NONE/extent", None).await,
        (StatusCode::NOT_FOUND, json!({ "error": "no_extent" }))
    );
    assert_eq!(
        common::get(&app, "/projects/P/views/V_HIDDEN/extent", None)
            .await
            .0,
        StatusCode::NOT_FOUND
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_view_summary_gives_ranges_values_and_time(db: PgPool) {
    project(&db, "P", true).await;
    project(&db, "Q", false).await;
    // Fixture DDL with fixed names (test code only).
    sqlx::raw_sql(
        "create table layers.mx_src_sum (gid serial, pop double precision, kind text, tags text[],
                                         mx_t0 integer, mx_t1 integer, geom geometry(Point, 4326));
         insert into layers.mx_src_sum (pop, kind, tags, mx_t0, mx_t1, geom) values
           (10, 'lake', '{a,b}', 100, 200, ST_MakePoint(6, 46)),
           (-999, 'lake', null, 150, 300, ST_MakePoint(6, 46)),
           (30, 'river', '{a,b}', null, null, ST_MakePoint(6, 46)),
           (null, ' ', null, 50, null, ST_MakePoint(6, 46)),
           (20, 'unknown', null, null, null, ST_MakePoint(6, 46));
         create table layers.mx_src_dec (gid serial, rate numeric, geom geometry(Point, 4326));
         insert into layers.mx_src_dec (rate, geom) values (2.5, ST_SetSRID(ST_MakePoint(6, 46), 4326));
         create table layers.mx_src_zero0 (gid serial, name text, geom geometry);
         insert into layers.mx_src_zero0 (name, geom) values ('In', ST_MakePoint(6, 46)), ('Out', ST_MakePoint(-60, -30));
         create table layers.mx_src_mask3857 (gid serial, geom geometry(Polygon, 3857));
         insert into layers.mx_src_mask3857 (geom) values (ST_Transform(ST_MakeEnvelope(0, 40, 20, 50, 4326), 3857));",
    )
    .execute(&db)
    .await
    .expect("layer");
    let with = |attr: &str, nulls: &str| {
        json!({ "source": { "layerInfo": { "name": "mx_src_sum" } },
                "attribute": { "name": attr },
                "style": { "nulls": [{ "value": nulls }] } })
    };
    view(&db, "V_NUM", "P", &["public"], with("pop", "-999")).await;
    view(&db, "V_TXT", "P", &["public"], with("kind", "unknown")).await;
    view(&db, "V_ARR", "P", &["public"], with("tags", "")).await;
    view(&db, "V_HIDDEN", "Q", &["members"], with("pop", "")).await;
    view(&db, "V_DEC", "P", &["public"], json!({ "source": { "layerInfo": { "name": "mx_src_dec" } }, "attribute": { "name": "rate" } })).await;
    view(
        &db,
        "V_ZERO_MASK",
        "P",
        &["public"],
        json!({ "source": { "layerInfo": { "name": "mx_src_zero0", "maskName": "mx_src_mask3857" } }, "attribute": { "name": "name" } }),
    )
    .await;
    let app = app(db);
    let time = json!({ "min": 50, "max": 300, "t0": true, "t1": true });
    let cases = [
        (
            "V_NUM",
            json!({ "name": "pop", "kind": "number", "min": 10, "max": 30 }),
        ),
        (
            "V_TXT",
            json!({ "name": "kind", "kind": "text", "truncated": false,
                         "values": [{ "value": "lake", "count": 2 }, { "value": "river", "count": 1 }] }),
        ),
        (
            "V_ARR",
            json!({ "name": "tags", "kind": "text", "truncated": false,
                         "values": [{ "value": "{a,b}", "count": 2 }] }),
        ),
    ];
    for (v, attribute) in cases {
        let (status, body) =
            common::get(&app, &format!("/projects/P/views/{v}/summary"), None).await;
        assert_eq!(status, StatusCode::OK, "{v}");
        assert_eq!(body, json!({ "attribute": attribute, "time": time }), "{v}");
    }
    // An array value is the text tiles carry, so a value filter matches it.
    let (_, _, tile) = fetch(&app, "/projects/P/views/V_ARR/tiles/0/0/0", None).await;
    assert!(has(&tile, "{a,b}"));
    // A numeric column is a number in tiles (numeric filters compare it).
    let (_, _, tile) = fetch(&app, "/projects/P/views/V_DEC/tiles/0/0/0", None).await;
    assert!(!has(&tile, "2.5"), "a double, not the text 2.5");
    // A source in SRID 0 with a mask in another SRID.
    let (status, body) = common::get(&app, "/projects/P/views/V_ZERO_MASK/summary", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body["attribute"]["values"],
        json!([{ "value": "In", "count": 1 }])
    );
    // A view the caller does not read: 404.
    assert_eq!(
        common::get(&app, "/projects/Q/views/V_HIDDEN/summary", None)
            .await
            .0,
        StatusCode::NOT_FOUND
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_masked_multipoint_keeps_only_its_points_in_the_mask(db: PgPool) {
    project(&db, "P", true).await;
    // Fixture DDL with fixed names (test code only): one feature, a point in
    // the mask (6, 46) and one far out (-60, -30), in the same z0 tile.
    sqlx::raw_sql(
        "create table layers.mx_src_multi (gid integer, name text, geom geometry(MultiPoint, 4326));
         insert into layers.mx_src_multi values (1, 'Both', ST_GeomFromText('MULTIPOINT((6 46),(-60 -30))', 4326));
         create table layers.mx_src_mmask (gid integer, geom geometry(Polygon, 4326));
         insert into layers.mx_src_mmask values (1, ST_MakeEnvelope(0, 40, 20, 50, 4326));",
    )
    .execute(&db)
    .await
    .expect("layers");
    view(
        &db,
        "V_MULTI",
        "P",
        &["public"],
        json!({ "source": { "layerInfo": { "name": "mx_src_multi", "maskName": "mx_src_mmask" } }, "attribute": { "name": "name" } }),
    )
    .await;
    let app = app(db);
    let (status, _, tile) = fetch(&app, "/projects/P/views/V_MULTI/tiles/0/0/0", None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(has(&tile, "Both"));
    // Its geometry is one point: two MVT coordinates would be a MoveTo with count 2.
    // The tile at z1 over (-60, -30) has nothing.
    assert_eq!(
        fetch(&app, "/projects/P/views/V_MULTI/tiles/1/0/1", None)
            .await
            .0,
        StatusCode::NO_CONTENT
    );
}
