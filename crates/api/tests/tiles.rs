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
