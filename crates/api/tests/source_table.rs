// SPDX-License-Identifier: GPL-3.0-or-later
//! Editable source attribute tables: ACL, keyset pagination, lightweight
//! geometry status, wide tables (> 50 columns), single feature GeoJSON/bbox,
//! and `gid` identity checks.

mod common;

use std::fmt::Write as _;

use axum::http::StatusCode;
use common::{DEVELOPER_ID, app, get, member, project, session, user, user_with_id};
use serde_json::{Value, json};
use sqlx::PgPool;

/// The tables a caller edits (the source search, `source_search.rs`).
const LIST: &str = "/projects/P/sources/search?capability=edit";

async fn register_source(
    db: &PgPool,
    id: &str,
    kind: &str,
    project_id: &str,
    editor_id: Option<i64>,
    editor_groups: &[&str],
    title_en: &str,
) {
    sqlx::query!("insert into sources (id, type) values ($1, $2)", id, kind)
        .execute(db)
        .await
        .expect("source");
    let groups: Vec<String> = editor_groups.iter().map(|s| (*s).to_owned()).collect();
    let data = json!({ "meta": { "text": { "title": { "en": title_en } } } });
    sqlx::query!(
        "insert into source_versions (source_id, type, project_id, editor_id, editor_groups, data)
         values ($1, $2, $3, $4, $5::text[], $6)",
        id,
        kind,
        project_id,
        editor_id,
        &groups,
        data
    )
    .execute(db)
    .await
    .expect("source_version");
}

async fn setup_world(db: &PgPool) -> (String, String, String, String) {
    project(db, "P", true).await;
    let guest_u = user(db, "guest@test").await;
    let member_u = user(db, "member@test").await;
    let editor_u = user(db, "editor@test").await;
    let dev_u = user_with_id(db, DEVELOPER_ID, "dev@test").await;

    member(db, "P", member_u, "member").await;
    member(db, "P", editor_u, "member").await;
    member(db, "P", dev_u, "publisher").await;

    sqlx::raw_sql(
        "create table layers.mx_edit_cities (
            gid serial primary key,
            name text not null,
            pop integer,
            active boolean,
            geom geometry(Point, 4326)
         );
         insert into layers.mx_edit_cities (name, pop, active, geom) values
           ('Geneva', 200, true, ST_SetSRID(ST_MakePoint(6.1, 46.2), 4326)),
           ('Bern', 140, true, ST_GeomFromText('POINT EMPTY', 4326)),
           ('Zurich', 420, false, null),
           ('Basel', 175, true, ST_SetSRID(ST_MakePoint(7.6, 47.5), 4326)),
           ('Lausanne', 140, true, ST_SetSRID(ST_MakePoint(6.6, 46.5), 4326));",
    )
    .execute(db)
    .await
    .expect("layer");

    register_source(
        db,
        "mx_edit_cities",
        "vector",
        "P",
        Some(editor_u),
        &["publishers"],
        "Swiss Cities",
    )
    .await;

    let guest_c = session(db, guest_u).await;
    let member_c = session(db, member_u).await;
    let editor_c = session(db, editor_u).await;
    let dev_c = session(db, dev_u).await;
    (guest_c, member_c, editor_c, dev_c)
}

#[sqlx::test(migrations = "../../migrations")]
async fn editable_sources_and_acl_enforce_source_and_geometry_permissions(db: PgPool) {
    let (guest_c, member_c, editor_c, dev_c) = setup_world(&db).await;
    let app = app(db);

    // Anonymous -> 401 on public project.
    let (st, _) = get(&app, LIST, None).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Signed-in non-member (guest) -> 403.
    let (st, _) = get(&app, LIST, Some(&guest_c)).await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Project member without source edit ACL -> empty list and 403 on table.
    let (st, body) = get(&app, LIST, Some(&member_c)).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(body["items"].as_array().expect("items").len(), 0);
    let (st, _) = get(
        &app,
        "/projects/P/sources/mx_edit_cities/table",
        Some(&member_c),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Source owner (non-developer) -> can edit attributes, not geometry.
    let (st, body) = get(&app, &format!("{LIST}&q=swiss"), Some(&editor_c)).await;
    assert_eq!(st, StatusCode::OK);
    let sources = body["items"].as_array().expect("items");
    assert_eq!(sources.len(), 1);
    assert_eq!(sources[0]["id"], "mx_edit_cities");
    assert_eq!(sources[0]["editable"], true);

    let (st, body) = get(
        &app,
        "/projects/P/sources/mx_edit_cities/table",
        Some(&editor_c),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(body["geometryEditAllowed"], false);
    assert_eq!(body["identity"]["gidValid"], true);
    assert_eq!(body["identity"]["hasGeom"], true);

    // Developer publisher -> can edit both attributes and geometry.
    let (st, body) = get(
        &app,
        "/projects/P/sources/mx_edit_cities/table",
        Some(&dev_c),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(body["geometryEditAllowed"], true);
}

#[sqlx::test(migrations = "../../migrations")]
async fn keyset_pagination_search_sort_and_geom_status(db: PgPool) {
    let (_, _, editor_c, _) = setup_world(&db).await;
    let app = app(db);

    // Page 1: 2 rows ascending by gid.
    let (st, p1) = get(
        &app,
        "/projects/P/sources/mx_edit_cities/table?limit=2",
        Some(&editor_c),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(p1["total"], 5);
    assert_eq!(p1["hasGeom"], true);
    assert_eq!(p1["geomSimpleType"], "point");
    let rows1 = p1["rows"].as_array().expect("rows1");
    assert_eq!(rows1.len(), 2);
    assert_eq!(rows1[0]["name"], "Geneva");
    assert_eq!(rows1[0]["__mx_geom_status"], "present");
    assert_eq!(rows1[1]["name"], "Bern");
    assert_eq!(rows1[1]["__mx_geom_status"], "empty");
    let after1 = p1["nextAfterGid"].as_i64().expect("nextAfterGid");
    assert_eq!(after1, 2);

    // Page 2 using keyset `after_gid=2&count=0`.
    let (st, p2) = get(
        &app,
        &format!("/projects/P/sources/mx_edit_cities/table?limit=2&after_gid={after1}&count=0"),
        Some(&editor_c),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(p2["total"], Value::Null);
    let rows2 = p2["rows"].as_array().expect("rows2");
    assert_eq!(rows2.len(), 2);
    assert_eq!(rows2[0]["name"], "Zurich");
    assert_eq!(rows2[0]["__mx_geom_status"], "null");
    assert_eq!(rows2[1]["name"], "Basel");
    assert_eq!(rows2[1]["__mx_geom_status"], "present");

    // Search filter `q=san` matches Lausanne only.
    let (st, ps) = get(
        &app,
        "/projects/P/sources/mx_edit_cities/table?q=san",
        Some(&editor_c),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(ps["total"], 1);
    assert_eq!(ps["rows"][0]["name"], "Lausanne");

    // Sort descending by pop.
    let (st, psort) = get(
        &app,
        "/projects/P/sources/mx_edit_cities/table?sort=pop&desc=1&limit=2",
        Some(&editor_c),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(psort["rows"][0]["name"], "Zurich");
    assert_eq!(psort["rows"][1]["name"], "Geneva");
}

#[sqlx::test(migrations = "../../migrations")]
async fn wide_table_over_50_columns_succeeds(db: PgPool) {
    let (_, _, editor_c, _) = setup_world(&db).await;
    let editor_u = sqlx::query_scalar!("select id from users where email = 'editor@test'")
        .fetch_one(&db)
        .await
        .expect("editor");

    let mut cols = String::from("gid serial primary key");
    for i in 1..=60 {
        let _ = write!(cols, ", c_{i} integer default {i}");
    }
    sqlx::raw_sql(&format!(
        "create table layers.mx_wide_src ({cols});
         insert into layers.mx_wide_src default values;"
    ))
    .execute(&db)
    .await
    .expect("wide table");

    register_source(
        &db,
        "mx_wide_src",
        "tabular",
        "P",
        Some(editor_u),
        &[],
        "Wide Table",
    )
    .await;

    let app = app(db);
    let (st, body) = get(
        &app,
        "/projects/P/sources/mx_wide_src/table",
        Some(&editor_c),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(body["columns"].as_array().expect("cols").len(), 61);
    assert_eq!(body["rows"][0]["c_60"], 60);
    assert_eq!(body["hasGeom"], false);
}

#[sqlx::test(migrations = "../../migrations")]
async fn feature_endpoint_returns_geojson_and_wgs84_bbox(db: PgPool) {
    let (_, _, editor_c, _) = setup_world(&db).await;
    let app = app(db);

    let (st, feat) = get(
        &app,
        "/projects/P/sources/mx_edit_cities/features/1",
        Some(&editor_c),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(feat["gid"], 1);
    assert_eq!(feat["attributes"]["name"], "Geneva");
    assert_eq!(feat["geomStatus"], "present");
    assert_eq!(feat["geom"]["type"], "Point");
    let bbox = feat["bbox"].as_array().expect("bbox");
    assert_eq!(bbox.len(), 4);
    assert!((bbox[0].as_f64().expect("minx") - 6.1).abs() < 1e-6);
    assert!((bbox[1].as_f64().expect("miny") - 46.2).abs() < 1e-6);

    // Missing gid -> 404.
    let (st, _) = get(
        &app,
        "/projects/P/sources/mx_edit_cities/features/999",
        Some(&editor_c),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND);
}

#[sqlx::test(migrations = "../../migrations")]
async fn identity_detects_invalid_duplicate_gid(db: PgPool) {
    let (_, _, editor_c, _) = setup_world(&db).await;
    let editor_u = sqlx::query_scalar!("select id from users where email = 'editor@test'")
        .fetch_one(&db)
        .await
        .expect("editor");

    sqlx::raw_sql(
        "create table layers.mx_dup_gid (gid integer, label text);
         insert into layers.mx_dup_gid values (1, 'a'), (1, 'b');",
    )
    .execute(&db)
    .await
    .expect("dup table");

    register_source(
        &db,
        "mx_dup_gid",
        "tabular",
        "P",
        Some(editor_u),
        &[],
        "Dup GID",
    )
    .await;

    let app = app(db);
    let (st, body) = get(
        &app,
        "/projects/P/sources/mx_dup_gid/table",
        Some(&editor_c),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(body["identity"]["hasGid"], true);
    assert_eq!(body["identity"]["gidValid"], false);
}

#[sqlx::test(migrations = "../../migrations")]
async fn benchmark_100k_rows_keyset_and_cell_update_stay_fast(db: PgPool) {
    let (_, _, editor_c, _) = setup_world(&db).await;
    let editor_u = sqlx::query_scalar!("select id from users where email = 'editor@test'")
        .fetch_one(&db)
        .await
        .expect("editor");

    sqlx::raw_sql(
        "create table layers.mx_bench_100k (
            gid serial primary key,
            label text,
            val integer,
            geom geometry(Point, 4326)
         );
         insert into layers.mx_bench_100k (label, val, geom)
         select 'row_' || g, g, ST_SetSRID(ST_MakePoint((g % 360) - 180, (g % 180) - 90), 4326)
         from generate_series(1, 100000) as g;
         analyze layers.mx_bench_100k;",
    )
    .execute(&db)
    .await
    .expect("100k rows");

    register_source(
        &db,
        "mx_bench_100k",
        "vector",
        "P",
        Some(editor_u),
        &[],
        "Bench 100k",
    )
    .await;

    let app = app(db.clone());

    // Deep keyset page at row 95,000 (count=0): O(log N) via PK index.
    let t0 = std::time::Instant::now();
    let (st, page) = get(
        &app,
        "/projects/P/sources/mx_bench_100k/table?limit=100&after_gid=95000&count=0",
        Some(&editor_c),
    )
    .await;
    let keyset_ms = t0.elapsed().as_millis();
    assert_eq!(st, StatusCode::OK);
    let rows = page["rows"].as_array().expect("rows");
    assert_eq!(rows.len(), 100);
    assert_eq!(rows[0]["gid"], 95001);
    assert_eq!(rows[0]["__mx_geom_status"], "present");
    assert!(
        keyset_ms < 100,
        "deep keyset page on 100k rows took {keyset_ms}ms (expected < 100ms)"
    );

    // Transactional cell update on gid 95,001.
    let t1 = std::time::Instant::now();
    let patches = mapx_api::source_edit_ws::apply_cell_updates(
        &db,
        "mx_bench_100k",
        "33333333-3333-4333-8333-333333333333",
        &json!([{ "gid": 95001, "column": "label", "value": "updated_95001" }]),
    )
    .await
    .expect("update 100k");
    let update_ms = t1.elapsed().as_millis();
    assert_eq!(patches[0]["value"], "updated_95001");
    assert!(
        update_ms < 100,
        "cell update on 100k rows took {update_ms}ms (expected < 100ms)"
    );
    eprintln!(
        "100k-row benchmark: keyset(after_gid=95000)={keyset_ms}ms, update_cell={update_ms}ms"
    );
}
