// SPDX-License-Identifier: GPL-3.0-or-later
//! The raster section of the view editor (docs/views.md, "Editing a view"):
//! tile and legend URLs, size, mirror, legend titles and the external
//! metadata source, against a fresh migrated database.

mod common;

use axum::http::StatusCode;
use common::{app, get, member, project, send, session, user};
use serde_json::{Value, json};
use sqlx::PgPool;

struct World {
    publisher: String,
    raster: i64,
    vector: i64,
}

async fn external(db: &PgPool, id: &str, readers: &[&str], title: &str) {
    sqlx::query!("insert into sources (id, type) values ($1, 'external')", id)
        .execute(db)
        .await
        .expect("source");
    let readers: Vec<String> = readers.iter().map(|s| (*s).to_owned()).collect();
    sqlx::query!(
        "insert into source_versions (source_id, type, project_id, readers, data)
         values ($1, 'external', 'P', $2::text[], jsonb_build_object('meta',
                 jsonb_build_object('text', jsonb_build_object('title', jsonb_build_object('en', $3::text)))))",
        id,
        &readers,
        title
    )
    .execute(db)
    .await
    .expect("source version");
}

async fn world(db: &PgPool) -> World {
    project(db, "P", true).await;
    let publisher = user(db, "publisher@mapx.test").await;
    member(db, "P", publisher, "publisher").await;
    external(db, "mx_meta", &["publishers"], "Land cover").await;
    external(db, "mx_hidden", &["self"], "Hidden").await;
    sqlx::query!("insert into views (id, type) values ('R', 'rt'), ('V', 'vt')")
        .execute(db)
        .await
        .expect("views");
    let raster = sqlx::query_scalar!(
        r#"insert into view_versions (view_id, type, project_id, editor_id, readers, editor_groups, data)
           values ('R', 'rt', 'P', $1, '{public}', '{self}',
                   '{"title": {"en": "Cover"},
                     "source": {"type": "raster", "tiles": ["https://old.org/t", "https://old.org/t"],
                                "meta": {"text": {"title": {"en": "Inline"}}}, "other": 1}}')
           returning id"#,
        publisher
    )
    .fetch_one(db)
    .await
    .expect("raster");
    let vector = sqlx::query_scalar!(
        r#"insert into view_versions (view_id, type, project_id, editor_id, readers, editor_groups, data)
           values ('V', 'vt', 'P', $1, '{public}', '{self}', '{"title": {"en": "Vector"}}')
           returning id"#,
        publisher
    )
    .fetch_one(db)
    .await
    .expect("vector");
    World {
        publisher: session(db, publisher).await,
        raster,
        vector,
    }
}

fn body(version: i64, raster: &Value) -> Value {
    json!({
        "versionId": version.to_string(),
        "title": { "en": "Cover" },
        "abstract": {},
        "projects": [],
        "readers": ["public"],
        "editorGroups": ["self"],
        "editors": [],
        "raster": raster,
    })
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_raster_source_is_saved_with_its_metadata_source(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    // External sources the publisher reads, for the metadata picker.
    let (status, found) = get(
        &app,
        "/projects/P/views/R/edit/sources?type=external",
        Some(&w.publisher),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{found}");
    assert_eq!(
        found["sources"],
        json!([{ "id": "mx_meta", "title": { "en": "Land cover" } }])
    );
    assert_eq!(
        get(
            &app,
            "/projects/P/views/R/edit/sources?type=raster",
            Some(&w.publisher)
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    let tiles = "https://maps.example.org/wms?service=WMS&request=GetMap&bbox={bbox-epsg-3857}";
    let raster = json!({
        "tiles": tiles,
        "legend": "https://maps.example.org/wms?request=GetLegendGraphic",
        "tileSize": 256,
        "useMirror": true,
        "legendTitles": { "en": "Cover classes" },
        "metadataId": "mx_meta",
    });
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/R",
        Some(&w.publisher),
        &body(w.raster, &raster),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    let (_, read) = get(&app, "/projects/P/views/R", Some(&w.publisher)).await;
    assert_eq!(
        read["view"]["data"]["source"],
        json!({ "type": "raster", "other": 1, "tiles": [tiles, tiles],
                "legend": "https://maps.example.org/wms?request=GetLegendGraphic",
                "tileSize": 256, "useMirror": true,
                "legendTitles": { "en": "Cover classes" }, "metadataId": "mx_meta" })
    );
    // The form names the metadata source.
    let (_, form) = get(&app, "/projects/P/views/R/edit", Some(&w.publisher)).await;
    assert_eq!(
        form["sources"],
        json!([{ "id": "mx_meta", "title": { "en": "Land cover" } }])
    );
    assert_eq!(form["view"]["data"]["source"]["tileSize"], 256);
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_raster_source_is_refused_when_it_does_not_fit(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let ok = "https://tiles.example.org/{z}/{x}/{y}.png";
    let cases = [
        (json!({ "tiles": "javascript:alert(1)" }), "bad_tiles"),
        (
            json!({ "tiles": ok, "legend": "ftp://x.org/l" }),
            "bad_legend",
        ),
        (json!({ "tiles": ok, "tileSize": 1024 }), "bad_tile_size"),
        (
            json!({ "tiles": ok, "metadataId": "mx_hidden" }),
            "bad_metadata",
        ),
        (json!({ "tiles": ok, "metadataId": "nope" }), "bad_metadata"),
    ];
    for (raster, code) in cases {
        let (status, res) = send(
            &app,
            "PUT",
            "/projects/P/views/R",
            Some(&w.publisher),
            &body(w.raster, &raster),
        )
        .await;
        assert_eq!(
            (status, res["error"].clone()),
            (StatusCode::BAD_REQUEST, json!(code)),
            "{raster}"
        );
    }
    // Not a raster view.
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &body(w.vector, &json!({ "tiles": ok })),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_raster"))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_metadata_link_is_kept_and_set_by_publishers_only(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let ok = "https://tiles.example.org/{z}/{x}/{y}.png";
    let raster = |meta: Value| json!({ "tiles": ok, "metadataId": meta });
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/R",
        Some(&w.publisher),
        &body(w.raster, &raster(json!("mx_meta"))),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    let version: i64 = res["versionId"]
        .as_str()
        .and_then(|s| s.parse().ok())
        .expect("id");
    // The link cannot be removed.
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/R",
        Some(&w.publisher),
        &body(version, &raster(Value::Null)),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_metadata"))
    );
    // Kept as it is, it stays even when its source is no longer readable.
    sqlx::query!("update source_versions set readers = '{self}' where source_id = 'mx_meta'")
        .execute(&db)
        .await
        .expect("readers");
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/R",
        Some(&w.publisher),
        &body(version, &raster(json!("mx_meta"))),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    // A member granted edit on the view edits it, but neither links metadata nor searches sources.
    let mem = user(&db, "member@mapx.test").await;
    member(&db, "P", mem, "member").await;
    let version: i64 = res["versionId"]
        .as_str()
        .and_then(|s| s.parse().ok())
        .expect("id");
    sqlx::query!(
        "insert into view_version_editors (version_id, user_id) values ($1, $2)",
        version,
        mem
    )
    .execute(&db)
    .await
    .expect("grant");
    let cookie = session(&db, mem).await;
    assert_eq!(
        get(
            &app,
            "/projects/P/views/R/edit/sources?type=external",
            Some(&cookie)
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    external(&db, "mx_other", &["members"], "Other").await;
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/R",
        Some(&cookie),
        &body(version, &raster(json!("mx_other"))),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_metadata"))
    );
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/R",
        Some(&cookie),
        &body(version, &raster(json!("mx_meta"))),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
}
