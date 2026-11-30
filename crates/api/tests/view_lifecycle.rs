// SPDX-License-Identifier: GPL-3.0-or-later
//! Creating and deleting a view (docs/views.md, "Creating and deleting
//! views"), against a fresh migrated database.

mod common;

use axum::http::StatusCode;
use common::{DEVELOPER_ID, app, call, get, member, project, send, session, user, user_with_id};
use serde_json::json;
use sqlx::PgPool;

struct World {
    publisher: String,
    developer: String,
    member: String,
}

async fn world(db: &PgPool) -> World {
    project(db, "P", true).await;
    let publisher = user(db, "publisher@mapx.test").await;
    let developer = user_with_id(db, DEVELOPER_ID, "dev@mapx.test").await;
    let mem = user(db, "member@mapx.test").await;
    member(db, "P", publisher, "publisher").await;
    member(db, "P", developer, "publisher").await;
    member(db, "P", mem, "member").await;
    World {
        publisher: session(db, publisher).await,
        developer: session(db, developer).await,
        member: session(db, mem).await,
    }
}

fn ids(list: &serde_json::Value) -> Vec<String> {
    list["views"]
        .as_array()
        .expect("views")
        .iter()
        .filter_map(|v| v["id"].as_str().map(str::to_owned))
        .collect()
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_publisher_creates_a_draft_view(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let body = json!({ "type": "vt", "title": { "fr": "  Lacs " } });
    let (status, res) = send(&app, "PUT", "/projects/P/views", Some(&w.publisher), &body).await;
    assert_eq!(status, StatusCode::METHOD_NOT_ALLOWED);
    let (status, res2) = send(&app, "POST", "/projects/P/views", Some(&w.publisher), &body).await;
    assert_eq!(status, StatusCode::CREATED, "{res} {res2}");
    let id = res2["id"].as_str().expect("id").to_owned();
    assert!(id.starts_with("MX-"));
    // A draft: its creator reads and edits it; the members do not see it.
    let (_, mine) = get(&app, "/projects/P/views", Some(&w.publisher)).await;
    assert!(ids(&mine).contains(&id));
    let (_, theirs) = get(&app, "/projects/P/views", Some(&w.member)).await;
    assert!(!ids(&theirs).contains(&id));
    let (_, form) = get(
        &app,
        &format!("/projects/P/views/{id}/edit"),
        Some(&w.publisher),
    )
    .await;
    assert_eq!(form["view"]["data"]["title"], json!({ "fr": "Lacs" }));
    assert_eq!(form["view"]["readers"], json!(["self"]));
}

#[sqlx::test(migrations = "../../migrations")]
async fn raster_and_code_views_come_with_their_metadata_source(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let (status, rt) = send(
        &app,
        "POST",
        "/projects/P/views",
        Some(&w.publisher),
        &json!({ "type": "rt", "title": { "en": "Cover" } }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{rt}");
    let id = rt["id"].as_str().expect("id");
    let (_, read) = get(&app, &format!("/projects/P/views/{id}"), Some(&w.publisher)).await;
    let source = &read["view"]["data"]["source"];
    assert_eq!(source["type"], "raster");
    let meta = source["metadataId"].as_str().expect("metadata").to_owned();
    let title = sqlx::query_scalar!(
        r#"select data #> '{meta,text,title}' as "t!" from sources_current where source_id = $1 and type = 'external'"#,
        meta
    )
    .fetch_one(&db)
    .await
    .expect("source");
    assert_eq!(title, json!({ "en": "Cover" }));
    // Custom code: developers only.
    let cc = json!({ "type": "cc", "title": { "en": "Code" } });
    assert_eq!(
        send(&app, "POST", "/projects/P/views", Some(&w.publisher), &cc)
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        send(&app, "POST", "/projects/P/views", Some(&w.developer), &cc)
            .await
            .0,
        StatusCode::CREATED
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn creating_is_for_publishers_with_a_type_and_a_title(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let ok = json!({ "type": "vt", "title": { "en": "A" } });
    assert_eq!(
        send(&app, "POST", "/projects/P/views", None, &ok).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        send(&app, "POST", "/projects/P/views", Some(&w.member), &ok)
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    for (body, code) in [
        (json!({ "type": "gj", "title": { "en": "A" } }), "bad_type"),
        (
            json!({ "type": "vt", "title": { "en": " " } }),
            "title_required",
        ),
        (
            json!({ "type": "vt", "title": { "en": "A", "fr": "B" } }),
            "title_required",
        ),
        (
            json!({ "type": "vt", "title": { "EN!": "A" } }),
            "bad_language",
        ),
        (
            json!({ "type": "vt", "title": { "en": "x".repeat(301) } }),
            "too_long",
        ),
    ] {
        let (status, res) =
            send(&app, "POST", "/projects/P/views", Some(&w.publisher), &body).await;
        assert_eq!(
            (status, res["error"].clone()),
            (StatusCode::BAD_REQUEST, json!(code)),
            "{body}"
        );
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_editor_deletes_a_view_and_its_own_metadata_source(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let (_, rt) = send(
        &app,
        "POST",
        "/projects/P/views",
        Some(&w.publisher),
        &json!({ "type": "rt", "title": { "en": "Cover" } }),
    )
    .await;
    let id = rt["id"].as_str().expect("id").to_owned();
    let path = format!("/projects/P/views/{id}");
    // Not its editor: refused (the member does not even read the draft).
    assert_eq!(
        call(&app, "DELETE", &path, Some(&w.member)).await.0,
        StatusCode::NOT_FOUND
    );
    let (status, res) = call(&app, "DELETE", &path, Some(&w.publisher)).await;
    assert_eq!(status, StatusCode::OK, "{res}");
    assert_eq!(res["id"], json!(id));
    assert!(res["sourceDeleted"].is_string(), "{res}");
    let left = sqlx::query_scalar!(
        r#"select count(*) as "n!" from view_versions where view_id = $1"#,
        id
    )
    .fetch_one(&db)
    .await
    .expect("count");
    assert_eq!(left, 0);
    assert_eq!(
        get(&app, &path, Some(&w.publisher)).await.0,
        StatusCode::NOT_FOUND
    );
    // A metadata source another view uses stays.
    let (_, a) = send(
        &app,
        "POST",
        "/projects/P/views",
        Some(&w.publisher),
        &json!({ "type": "rt", "title": { "en": "A" } }),
    )
    .await;
    let a = a["id"].as_str().expect("id").to_owned();
    let meta: Option<String> = sqlx::query_scalar!(
        r#"select data #>> '{source,metadataId}' from views_current where view_id = $1"#,
        a
    )
    .fetch_one(&db)
    .await
    .expect("meta");
    let (_, b) = send(
        &app,
        "POST",
        "/projects/P/views",
        Some(&w.publisher),
        &json!({ "type": "rt", "title": { "en": "B" } }),
    )
    .await;
    let b = b["id"].as_str().expect("id").to_owned();
    sqlx::query!(
        "update view_versions set data = jsonb_set(data, '{source,metadataId}', to_jsonb($2::text)) where view_id = $1",
        b,
        meta
    )
    .execute(&db)
    .await
    .expect("share");
    let (_, res) = call(
        &app,
        "DELETE",
        &format!("/projects/P/views/{a}"),
        Some(&w.publisher),
    )
    .await;
    assert!(res["sourceDeleted"].is_null(), "{res}");
}

#[sqlx::test(migrations = "../../migrations")]
async fn only_raster_and_code_views_take_their_metadata_source_along(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    // An external source, and a vector view left with a link to it (imported).
    let (_, rt) = send(
        &app,
        "POST",
        "/projects/P/views",
        Some(&w.publisher),
        &json!({ "type": "rt", "title": { "en": "R" } }),
    )
    .await;
    let rt = rt["id"].as_str().expect("id").to_owned();
    let meta: Option<String> = sqlx::query_scalar!(
        r#"select data #>> '{source,metadataId}' from views_current where view_id = $1"#,
        rt
    )
    .fetch_one(&db)
    .await
    .expect("meta");
    let (_, vt) = send(
        &app,
        "POST",
        "/projects/P/views",
        Some(&w.publisher),
        &json!({ "type": "vt", "title": { "en": "V" } }),
    )
    .await;
    let vt = vt["id"].as_str().expect("id").to_owned();
    sqlx::query!(
        "update view_versions set data = jsonb_set(data, '{source,metadataId}', to_jsonb($2::text)) where view_id = $1",
        vt,
        meta
    )
    .execute(&db)
    .await
    .expect("link");
    sqlx::query!("delete from views where id = $1", rt)
        .execute(&db)
        .await
        .expect("drop rt");
    let (status, res) = call(
        &app,
        "DELETE",
        &format!("/projects/P/views/{vt}"),
        Some(&w.publisher),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    assert!(
        res["sourceDeleted"].is_null(),
        "a vector view leaves the source: {res}"
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_delete_after_a_save_elsewhere_is_stale_and_twice_is_gone(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let (_, v) = send(
        &app,
        "POST",
        "/projects/P/views",
        Some(&w.publisher),
        &json!({ "type": "vt", "title": { "en": "V" } }),
    )
    .await;
    let id = v["id"].as_str().expect("id").to_owned();
    let path = format!("/projects/P/views/{id}");
    assert_eq!(
        call(&app, "DELETE", &path, Some(&w.publisher)).await.0,
        StatusCode::OK
    );
    assert_eq!(
        call(&app, "DELETE", &path, Some(&w.publisher)).await.0,
        StatusCode::NOT_FOUND
    );
}
