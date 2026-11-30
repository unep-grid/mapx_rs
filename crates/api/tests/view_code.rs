// SPDX-License-Identifier: GPL-3.0-or-later
//! The code of a custom code view (docs/views.md, "Editing a view"): saved
//! by developers only, without the General fields (kept as stored), against
//! a fresh migrated database.

mod common;

use axum::http::StatusCode;
use common::{DEVELOPER_ID, app, get, member, project, send, session, user, user_with_id};
use serde_json::json;
use sqlx::PgPool;

struct World {
    developer: String,
    publisher: String,
    version: i64,
    vector: i64,
    granted: i64,
}

async fn world(db: &PgPool) -> World {
    project(db, "P", true).await;
    let developer = user_with_id(db, DEVELOPER_ID, "dev@mapx.test").await;
    let publisher = user(db, "publisher@mapx.test").await;
    let granted = user(db, "granted@mapx.test").await;
    for u in [developer, publisher, granted] {
        member(db, "P", u, "publisher").await;
    }
    sqlx::query!("insert into views (id, type) values ('C', 'cc'), ('V', 'vt')")
        .execute(db)
        .await
        .expect("views");
    let version = sqlx::query_scalar!(
        r#"insert into view_versions (view_id, type, project_id, editor_id, readers, editor_groups, data)
           values ('C', 'cc', 'P', $1, '{public,members}', '{publishers}',
                   '{"title": {"en": "Code"}, "methods": "return {};", "source": {"type": "custom"}}')
           returning id"#,
        publisher
    )
    .fetch_one(db)
    .await
    .expect("cc");
    sqlx::query!(
        "insert into view_version_editors (version_id, user_id) values ($1, $2)",
        version,
        granted
    )
    .execute(db)
    .await
    .expect("grant");
    let vector = sqlx::query_scalar!(
        r#"insert into view_versions (view_id, type, project_id, editor_id, readers, editor_groups, data)
           values ('V', 'vt', 'P', $1, '{public}', '{publishers}', '{"title": {"en": "Vector"}}')
           returning id"#,
        publisher
    )
    .fetch_one(db)
    .await
    .expect("vt");
    World {
        developer: session(db, developer).await,
        publisher: session(db, publisher).await,
        version,
        vector,
        granted,
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_developer_saves_the_code_alone(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let (_, form) = get(&app, "/projects/P/views/C/edit", Some(&w.developer)).await;
    assert_eq!(form["view"]["data"]["methods"], "return {};");
    assert_eq!(form["writeCode"], true);
    let body = json!({
        "versionId": w.version.to_string(),
        "code": { "methods": "return { onInit() {} };", "metadataId": null },
    });
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/C",
        Some(&w.developer),
        &body,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    let (_, read) = get(&app, "/projects/P/views/C", Some(&w.developer)).await;
    let view = &read["view"];
    assert_eq!(view["data"]["methods"], "return { onInit() {} };");
    // The General part, not sent, stays as stored.
    assert_eq!(view["data"]["title"], json!({ "en": "Code" }));
    assert_eq!(view["readers"], json!(["public", "members"]));
    assert_eq!(view["editorGroups"], json!(["publishers"]));
    assert_eq!(view["data"]["source"], json!({ "type": "custom" }));
    let id: i64 = res["versionId"]
        .as_str()
        .and_then(|s| s.parse().ok())
        .expect("id");
    let mut editors = sqlx::query_scalar!(
        "select user_id from view_version_editors where version_id = $1",
        id
    )
    .fetch_all(&db)
    .await
    .expect("editors");
    editors.sort_unstable();
    assert_eq!(editors, [w.granted], "the grants stay as they are");
    let editor: Option<i64> =
        sqlx::query_scalar!("select editor_id from view_versions where id = $1", id)
            .fetch_one(&db)
            .await
            .expect("editor");
    assert_eq!(
        editor,
        Some(DEVELOPER_ID),
        "the developer is the last editor"
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn only_developers_write_code_and_only_in_custom_code_views(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let (_, form) = get(&app, "/projects/P/views/C/edit", Some(&w.publisher)).await;
    assert_eq!(form["writeCode"], false);
    let code = json!({ "methods": "x" });
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/C",
        Some(&w.publisher),
        &json!({ "versionId": w.version.to_string(), "code": code }),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_code"))
    );
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.developer),
        &json!({ "versionId": w.vector.to_string(), "code": code }),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_code"))
    );
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/C",
        Some(&w.developer),
        &json!({ "versionId": w.version.to_string(), "code": { "methods": 3 } }),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_code"))
    );
    // Without a version, nothing is saved.
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/C",
        Some(&w.developer),
        &json!({ "code": code }),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_version"))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_general_field_asks_for_the_whole_section_and_an_empty_save_is_refused(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let version = w.version.to_string();
    for (body, code) in [
        (
            json!({ "versionId": version, "readers": ["self"] }),
            "title_required",
        ),
        (json!({ "versionId": version }), "nothing_to_save"),
    ] {
        let (status, res) = send(
            &app,
            "PUT",
            "/projects/P/views/C",
            Some(&w.publisher),
            &body,
        )
        .await;
        assert_eq!(
            (status, res["error"].clone()),
            (StatusCode::BAD_REQUEST, json!(code)),
            "{body}"
        );
    }
}
