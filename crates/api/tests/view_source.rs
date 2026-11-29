// SPDX-License-Identifier: GPL-3.0-or-later
//! The source section of the view editor (docs/views.md, "Editing a view"):
//! the sources a publisher may pick, a source's geometry and attributes, and
//! a save that changes the layer, against a fresh migrated database.

mod common;

use axum::http::StatusCode;
use common::{app, get, member, project, send, session, user};
use serde_json::{Value, json};
use sqlx::PgPool;

struct World {
    publisher: String,
    version: i64,
}

async fn source(db: &PgPool, id: &str, readers: &[&str], editor: Option<i64>, title: &str) {
    sqlx::query!("insert into sources (id, type) values ($1, 'vector')", id)
        .execute(db)
        .await
        .expect("source");
    let readers: Vec<String> = readers.iter().map(|s| (*s).to_owned()).collect();
    sqlx::query!(
        "insert into source_versions (source_id, type, project_id, editor_id, readers, data)
         values ($1, 'vector', 'P', $2, $3::text[], jsonb_build_object('meta',
                 jsonb_build_object('text', jsonb_build_object('title', jsonb_build_object('en', $4::text)))))",
        id,
        editor,
        &readers,
        title
    )
    .execute(db)
    .await
    .expect("source version");
}

/// P: a publisher; three layers (lakes: polygons, rivers: lines, secret:
/// read by its editor only); V shows the lakes by depth.
async fn world(db: &PgPool) -> World {
    project(db, "P", true).await;
    let publisher = user(db, "publisher@mapx.test").await;
    let other = user(db, "other@mapx.test").await;
    member(db, "P", publisher, "publisher").await;
    member(db, "P", other, "publisher").await;
    // Fixture DDL with fixed names (test code only).
    sqlx::raw_sql(
        "create table layers.mx_lakes (gid serial primary key, depth numeric, name text,
                                       _mx_valid boolean, geom geometry(Polygon, 4326));
         insert into layers.mx_lakes (depth, name, geom) values
           (10, 'Leman', ST_GeomFromText('POLYGON((6 46,7 46,7 47,6 46))', 4326));
         create table layers.mx_rivers (gid serial primary key, name text, len integer,
                                        geom geometry(LineString, 4326));
         insert into layers.mx_rivers (name, len, geom) values
           ('Rhone', 800, ST_GeomFromText('LINESTRING(6 46,7 47)', 4326)),
           ('Arve', 100, ST_GeomFromText('LINESTRING(6 46,6.5 46.5)', 4326));
         create table layers.mx_secret (gid serial primary key, name text,
                                        geom geometry(Point, 4326));",
    )
    .execute(db)
    .await
    .expect("layers");
    source(db, "mx_lakes", &["publishers"], None, "Lakes").await;
    source(db, "mx_rivers", &["publishers"], None, "Rivers").await;
    source(db, "mx_secret", &["self"], Some(other), "Secret").await;
    sqlx::query!("insert into views (id, type) values ('V', 'vt'), ('R', 'rt')")
        .execute(db)
        .await
        .expect("views");
    let version = sqlx::query_scalar!(
        r#"insert into view_versions (view_id, type, project_id, editor_id, readers, editor_groups, data)
           values ('V', 'vt', 'P', $1, '{public}', '{self}',
                   '{"title": {"en": "Lakes"},
                     "source": {"type": "vector", "allowDownload": true,
                                "layerInfo": {"name": "mx_lakes", "maskName": null}},
                     "attribute": {"name": "depth", "type": "number", "names": ["depth"]},
                     "geometry": {"type": "polygon"},
                     "style": {"rules": [{"value": 1}]}}')
           returning id"#,
        publisher
    )
    .fetch_one(db)
    .await
    .expect("version");
    sqlx::query!(
        r#"insert into view_versions (view_id, type, project_id, editor_id, readers, data)
           values ('R', 'rt', 'P', $1, '{public}', '{"title": {"en": "Raster"}}')"#,
        publisher
    )
    .execute(db)
    .await
    .expect("raster");
    World {
        publisher: session(db, publisher).await,
        version,
    }
}

fn ids(body: &Value) -> Vec<String> {
    body["sources"]
        .as_array()
        .expect("sources")
        .iter()
        .filter_map(|s| s["id"].as_str().map(str::to_owned))
        .collect()
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_publisher_picks_among_the_sources_they_read(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let base = "/projects/P/views/V/edit/sources";
    let (status, body) = get(&app, base, Some(&w.publisher)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(ids(&body), ["mx_lakes", "mx_rivers"]);
    assert_eq!(body["sources"][1]["title"], json!({ "en": "Rivers" }));
    let (_, body) = get(&app, &format!("{base}?q=RIV"), Some(&w.publisher)).await;
    assert_eq!(ids(&body), ["mx_rivers"]);
    // A source's geometry and attributes (no gid, geometry, nor _mx columns).
    let (status, info) = get(&app, &format!("{base}/mx_rivers"), Some(&w.publisher)).await;
    assert_eq!(status, StatusCode::OK, "{info}");
    assert_eq!(info["geometry"], json!({ "kind": "line", "count": 2 }));
    assert_eq!(
        info["attributes"],
        json!([{ "name": "name", "type": "string" }, { "name": "len", "type": "number" }])
    );
    let (_, lakes) = get(&app, &format!("{base}/mx_lakes"), Some(&w.publisher)).await;
    assert_eq!(
        lakes["attributes"],
        json!([{ "name": "depth", "type": "number" }, { "name": "name", "type": "string" }])
    );
    // Not readable, or not a source: not found.
    for id in ["mx_secret", "nope", "..%2Fx"] {
        assert_eq!(
            get(&app, &format!("{base}/{id}"), Some(&w.publisher))
                .await
                .0,
            StatusCode::NOT_FOUND,
            "{id}"
        );
    }
}

fn save_body(version: i64, source: &Value) -> Value {
    json!({
        "versionId": version.to_string(),
        "title": { "en": "Lakes" },
        "abstract": {},
        "projects": [],
        "readers": ["public"],
        "editorGroups": ["self"],
        "editors": [],
        "source": source,
    })
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_new_layer_sets_what_it_owns_and_keeps_the_rest(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let source = json!({ "layer": "mx_rivers", "attribute": "name", "attributes": ["len"], "mask": "mx_lakes" });
    let (status, body) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &save_body(w.version, &source),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (_, read) = get(&app, "/projects/P/views/V", Some(&w.publisher)).await;
    let data = &read["view"]["data"];
    assert_eq!(
        data["source"],
        json!({ "type": "vector", "allowDownload": true,
                "layerInfo": { "name": "mx_rivers", "maskName": "mx_lakes" } })
    );
    // Types come from the layer, not the body.
    assert_eq!(
        data["attribute"],
        json!({ "name": "name", "type": "string", "names": ["name", "len"] })
    );
    assert_eq!(data["geometry"], json!({ "type": "line" }));
    assert_eq!(data["style"], json!({ "spriteEnable": false }));
    // The editor reads the source part back.
    let (_, form) = get(&app, "/projects/P/views/V/edit", Some(&w.publisher)).await;
    assert_eq!(
        form["view"]["data"]["source"]["layerInfo"]["name"],
        "mx_rivers"
    );
    assert_eq!(
        form["view"]["data"]["attribute"]["names"],
        json!(["name", "len"])
    );
    // With the titles of the layer and mask in use.
    let mut sources = form["sources"].as_array().expect("sources").clone();
    sources.sort_by_key(|s| s["id"].as_str().map(str::to_owned));
    assert_eq!(
        Value::Array(sources),
        json!([{ "id": "mx_lakes", "title": { "en": "Lakes" } },
               { "id": "mx_rivers", "title": { "en": "Rivers" } }])
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_source_is_refused_when_the_caller_does_not_read_it_or_it_does_not_fit(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let cases = [
        (
            "V",
            json!({ "layer": "mx_secret", "attribute": "name" }),
            "bad_source",
        ),
        (
            "V",
            json!({ "layer": "mx_rivers", "attribute": "depth" }),
            "bad_attribute",
        ),
        (
            "V",
            json!({ "layer": "mx_rivers", "attribute": "name", "attributes": ["nope"] }),
            "bad_attribute",
        ),
        (
            "V",
            json!({ "layer": "mx_rivers", "attribute": "name", "mask": "mx_secret" }),
            "bad_source",
        ),
        (
            "V",
            json!({ "layer": "mx_rivers", "attribute": "name", "mask": "mx_rivers" }),
            "bad_source",
        ),
        (
            "V",
            json!({ "layer": "mx_secret", "attribute": "gid" }),
            "bad_source",
        ),
    ];
    for (view, source, code) in cases {
        let (status, body) = send(
            &app,
            "PUT",
            &format!("/projects/P/views/{view}"),
            Some(&w.publisher),
            &save_body(w.version, &source),
        )
        .await;
        assert_eq!(
            (status, body["error"].clone()),
            (StatusCode::BAD_REQUEST, json!(code)),
            "{source}"
        );
    }
    // A raster view has no vector source.
    let raster: i64 =
        sqlx::query_scalar!(r#"select id as "id!" from views_current where view_id = 'R'"#)
            .fetch_one(&db)
            .await
            .expect("raster");
    let (status, body) = send(
        &app,
        "PUT",
        "/projects/P/views/R",
        Some(&w.publisher),
        &save_body(
            raster,
            &json!({ "layer": "mx_rivers", "attribute": "name" }),
        ),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_source"))
    );
    // The layer in use stays usable without being listed (the attribute changes).
    let (status, body) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &save_body(
            w.version,
            &json!({ "layer": "mx_lakes", "attribute": "name" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
}
