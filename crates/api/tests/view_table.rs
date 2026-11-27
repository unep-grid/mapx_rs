// SPDX-License-Identifier: GPL-3.0-or-later
//! Attribute table of a view (docs/views.md, "Attribute table"): the view's
//! columns of its source, paged and sorted, with the filters of the view, in
//! its mask, for callers who read the view.

mod common;

use axum::http::StatusCode;
use common::{app, get, project};
use serde_json::{Value, json};
use sqlx::PgPool;

async fn view(db: &PgPool, id: &str, project: &str, readers: &[&str], data: Value) {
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

/// Five places, one outside the mask, with a secret column the view does not use.
async fn world(db: &PgPool) {
    project(db, "P", true).await;
    project(db, "Q", false).await;
    // Fixture DDL with fixed names (test code only).
    sqlx::raw_sql(
        "create table layers.mx_src_tab (gid serial primary key, name text, kind text, pop integer,
                                         mx_t0 integer, mx_t1 integer, secret text, geom geometry(Point, 4326));
         insert into layers.mx_src_tab (name, kind, pop, mx_t0, mx_t1, secret, geom) values
           ('Geneva', 'city', 200, 10, 20, 's', ST_SetSRID(ST_MakePoint(6.1, 46.2), 4326)),
           ('Bern', 'city', 140, 30, 40, 's', ST_SetSRID(ST_MakePoint(7.4, 46.9), 4326)),
           ('Aletsch', 'glacier', null, 15, 35, 's', ST_SetSRID(ST_MakePoint(8.0, 46.5), 4326)),
           ('Zurich', 'city', 420, 50, 60, 's', ST_SetSRID(ST_MakePoint(8.5, 47.4), 4326)),
           ('Far', 'city', 1, 10, 20, 's', ST_SetSRID(ST_MakePoint(-60, -30), 4326));
         create table layers.mx_src_tmask (gid serial, geom geometry(Polygon, 4326));
         insert into layers.mx_src_tmask (geom) values (ST_MakeEnvelope(0, 40, 20, 50, 4326));",
    )
    .execute(db)
    .await
    .expect("layers");
    let data = |mask: Option<&str>| {
        json!({ "source": { "layerInfo": { "name": "mx_src_tab", "maskName": mask } },
                "attribute": { "name": "kind", "names": ["name", "pop", "mx_t0", "mx_t1", "nope"] } })
    };
    view(db, "V_TAB", "P", &["public"], data(None)).await;
    view(db, "V_MASK", "P", &["public"], data(Some("mx_src_tmask"))).await;
    view(db, "V_HIDDEN", "Q", &["members"], data(None)).await;
}

fn names(body: &Value) -> Vec<String> {
    let cols: Vec<String> = body["columns"]
        .as_array()
        .expect("columns")
        .iter()
        .map(|c| c["name"].as_str().expect("name").to_owned())
        .collect();
    let at = cols.iter().position(|c| c == "name").expect("name column");
    body["rows"]
        .as_array()
        .expect("rows")
        .iter()
        .map(|r| r[at].as_str().unwrap_or_default().to_owned())
        .collect()
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_table_gives_the_view_columns_paged_and_sorted(db: PgPool) {
    world(&db).await;
    let app = app(db);
    let (status, body) = get(
        &app,
        "/projects/P/views/V_TAB/table?limit=2&sort=pop&desc=1",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // The view's attributes and gid, in that order; nothing else.
    let cols: Vec<&str> = body["columns"]
        .as_array()
        .expect("columns")
        .iter()
        .map(|c| c["name"].as_str().unwrap_or_default())
        .collect();
    assert_eq!(cols, ["name", "pop", "mx_t0", "mx_t1", "kind", "gid"]);
    assert_eq!(body["columns"][1]["type"], "integer");
    assert_eq!(body["total"], 5);
    assert_eq!(names(&body), ["Zurich", "Geneva"]);
    let (_, next) = get(
        &app,
        "/projects/P/views/V_TAB/table?limit=2&offset=2&sort=pop&desc=1",
        None,
    )
    .await;
    assert_eq!(names(&next), ["Bern", "Far"]);
    // Nulls last; an unknown sort column sorts by gid.
    let (_, all) = get(&app, "/projects/P/views/V_TAB/table?sort=pop", None).await;
    assert_eq!(names(&all).last().map(String::as_str), Some("Aletsch"));
    let (_, by_gid) = get(&app, "/projects/P/views/V_TAB/table?sort=secret", None).await;
    assert_eq!(
        names(&by_gid),
        ["Geneva", "Bern", "Aletsch", "Zurich", "Far"]
    );
    // Limits: at most 500 rows a page; bad numbers are refused.
    assert_eq!(
        get(&app, "/projects/P/views/V_TAB/table?limit=501", None)
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        get(&app, "/projects/P/views/V_TAB/table?offset=-1", None)
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    // A view the caller does not read: 404.
    assert_eq!(
        get(&app, "/projects/Q/views/V_HIDDEN/table", None).await.0,
        StatusCode::NOT_FOUND
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_table_follows_the_filters_and_the_mask(db: PgPool) {
    world(&db).await;
    let app = app(db);
    let rows = |q: &'static str| {
        let app = app.clone();
        async move {
            let (status, body) =
                get(&app, &format!("/projects/P/views/V_TAB/table?{q}"), None).await;
            assert_eq!(status, StatusCode::OK, "{q}");
            names(&body)
        }
    };
    // Values of the attribute (the search of the settings).
    assert_eq!(rows("v=glacier").await, ["Aletsch"]);
    // Legend classes: values, numeric ranges, the null class (any of them).
    assert_eq!(rows("lv=glacier&lv=none").await, ["Aletsch"]);
    // Numeric range on the styled attribute: here `kind` is text, so ignored.
    assert_eq!(rows("min=100&max=300").await.len(), 5);
    // Time: periods overlapping [12, 16].
    assert_eq!(rows("tfrom=12&tto=16").await, ["Geneva", "Aletsch", "Far"]);
    // Together: all must hold.
    assert_eq!(rows("v=city&tfrom=12&tto=16").await, ["Geneva", "Far"]);
    // A masked view: nothing outside the mask.
    let (_, masked) = get(&app, "/projects/P/views/V_MASK/table", None).await;
    assert_eq!(masked["total"], 4);
    assert!(!names(&masked).contains(&"Far".to_owned()));
    // A value is bound, never spliced.
    assert!(rows("v=%27%29%20or%201%3D1%20--").await.is_empty());
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_numeric_attribute_filters_by_range_and_legend_classes(db: PgPool) {
    world(&db).await;
    view(
        &db,
        "V_POP",
        "P",
        &["public"],
        json!({ "source": { "layerInfo": { "name": "mx_src_tab" } }, "attribute": { "name": "pop", "names": ["name"] } }),
    )
    .await;
    let app = app(db);
    let rows = |q: &'static str| {
        let app = app.clone();
        async move {
            names(
                &get(&app, &format!("/projects/P/views/V_POP/table?{q}"), None)
                    .await
                    .1,
            )
        }
    };
    // The range keeps nulls (the null class stays on the map).
    assert_eq!(rows("min=100&max=300").await, ["Geneva", "Bern", "Aletsch"]);
    // Legend classes: [100, 150] and [400, open), or the null class.
    assert_eq!(rows("lr=100,150&lr=400,").await, ["Bern", "Zurich"]);
    assert_eq!(rows("lr=100,150&ln=1").await, ["Bern", "Aletsch"]);
    // A bad range is refused.
    assert_eq!(
        get(&app, "/projects/P/views/V_POP/table?lr=x,1", None)
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_table_shows_no_spatial_column_and_follows_the_map_rules(db: PgPool) {
    world(&db).await;
    // Fixture DDL with fixed names (test code only).
    sqlx::raw_sql("alter table layers.mx_src_tab add column other geometry(Point, 4326); update layers.mx_src_tab set other = ST_MakePoint(-70, -40);")
        .execute(&db)
        .await
        .expect("second geometry");
    // Names a second geometry, and mx_t0 only (no mx_t1 shown).
    view(
        &db,
        "V_T0",
        "P",
        &["public"],
        json!({ "source": { "layerInfo": { "name": "mx_src_tab", "maskName": "mx_src_tmask" } },
                "attribute": { "name": "pop", "names": ["name", "other", "mx_t0"] } }),
    )
    .await;
    let app = app(db);
    let (status, body) = get(&app, "/projects/P/views/V_T0/table", None).await;
    assert_eq!(status, StatusCode::OK);
    let cols: Vec<&str> = body["columns"]
        .as_array()
        .expect("columns")
        .iter()
        .map(|c| c["name"].as_str().unwrap_or_default())
        .collect();
    assert_eq!(cols, ["name", "mx_t0", "pop", "gid"], "no spatial column");
    // Nor in tiles.
    let res = get(&app, "/projects/P/views/V_T0/tiles/0/0/0", None).await;
    assert_eq!(res.0, StatusCode::OK);
    // mx_t1 not shown: starts within the range, as the map.
    let rows = |q: &'static str| {
        let app = app.clone();
        async move {
            names(
                &get(&app, &format!("/projects/P/views/V_T0/table?{q}"), None)
                    .await
                    .1,
            )
        }
    };
    assert_eq!(rows("tfrom=12&tto=16").await, ["Aletsch"]);
    // A legend filter whose classes match nothing: no row, as on the map.
    assert!(rows("lx=1").await.is_empty());
    // Bound inclusivity of a class: [100, 200) leaves 200 out.
    assert_eq!(rows("lx=1&lr=100,200,1,0").await, ["Bern"]);
    // No total when the client has it.
    let (_, page) = get(&app, "/projects/P/views/V_T0/table?count=0", None).await;
    assert_eq!(page["total"], Value::Null);
}
