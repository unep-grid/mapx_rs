// SPDX-License-Identifier: GPL-3.0-or-later
//! Saving a view (docs/views.md, "Editing a view"): who saves, the version
//! check, what the new version keeps, against a fresh migrated database.

mod common;

use axum::http::StatusCode;
use common::{app, get, member, project, send, session, user};
use serde_json::{Value, json};
use sqlx::PgPool;

struct World {
    publisher: String,
    publisher_id: i64,
    member: String,
    member_id: i64,
    outsider: String,
    reader_id: i64,
    version: i64,
}

/// P (public): V, edited by its publisher, read by the public and one user
/// by id, with a style the General section does not own. The publisher also
/// publishes in R and is only a member of M.
async fn world(db: &PgPool) -> World {
    for (p, public) in [("P", true), ("R", false), ("M", false)] {
        project(db, p, public).await;
    }
    let publisher_id = user(db, "publisher@mapx.test").await;
    let member_id = user(db, "member@mapx.test").await;
    let outsider_id = user(db, "outsider@mapx.test").await;
    let reader_id = user(db, "reader@mapx.test").await;
    member(db, "P", publisher_id, "publisher").await;
    member(db, "P", member_id, "member").await;
    member(db, "R", publisher_id, "publisher").await;
    member(db, "M", publisher_id, "member").await;
    sqlx::query!("insert into views (id, type) values ('V', 'vt')")
        .execute(db)
        .await
        .expect("view");
    let version = sqlx::query_scalar!(
        r#"insert into view_versions (view_id, type, project_id, editor_id, readers, editor_groups, data)
           values ('V', 'vt', 'P', $1, '{public}', '{self}',
                   '{"title": {"en": "Old"}, "style": {"rules": [1]}, "projects": ["M"]}')
           returning id"#,
        publisher_id
    )
    .fetch_one(db)
    .await
    .expect("version");
    sqlx::query!(
        "insert into view_version_readers (version_id, user_id) values ($1, $2)",
        version,
        reader_id
    )
    .execute(db)
    .await
    .expect("reader");
    World {
        publisher: session(db, publisher_id).await,
        publisher_id,
        member: session(db, member_id).await,
        member_id,
        outsider: session(db, outsider_id).await,
        reader_id,
        version,
    }
}

fn general(version: i64) -> Value {
    json!({
        "versionId": version.to_string(),
        "title": { "en": "Lakes", "fr": "Lacs" },
        "abstract": { "en": "About lakes" },
        "projects": ["M", "R"],
        "readers": ["public"],
        "editorGroups": ["self", "publishers"],
        "editors": [],
    })
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_editor_saves_a_new_version_keeping_the_rest(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let (status, body) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &general(w.version),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let view = &body["view"];
    assert_ne!(view["versionId"], json!(w.version.to_string()));
    assert_eq!(
        view["data"]["title"],
        json!({ "en": "Lakes", "fr": "Lacs" })
    );
    assert_eq!(view["data"]["projects"], json!(["M", "R"]));
    assert_eq!(view["data"]["style"], json!({ "rules": [1] }), "kept");
    assert_eq!(view["editorGroups"], json!(["self", "publishers"]));
    assert_eq!(view["editorId"], json!(w.publisher_id.to_string()));
    // The list reads the new version; the old one stays.
    let (_, list) = get(&app, "/projects/P/views", None).await;
    assert_eq!(list["views"][0]["data"]["title"]["en"], "Lakes");
    let versions =
        sqlx::query_scalar!(r#"select count(*) as "n!" from view_versions where view_id = 'V'"#)
            .fetch_one(&db)
            .await
            .expect("count");
    assert_eq!(versions, 2);
    // Readers by id are copied; the caller is an editor by id.
    let new_id: i64 = view["versionId"]
        .as_str()
        .and_then(|s| s.parse().ok())
        .expect("id");
    let readers = sqlx::query_scalar!(
        "select user_id from view_version_readers where version_id = $1",
        new_id
    )
    .fetch_all(&db)
    .await
    .expect("readers");
    assert_eq!(readers, [w.reader_id]);
    let editors = sqlx::query_scalar!(
        "select user_id from view_version_editors where version_id = $1",
        new_id
    )
    .fetch_all(&db)
    .await
    .expect("editors");
    assert_eq!(editors, [w.publisher_id]);
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_save_from_an_older_version_is_stale(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let first = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &general(w.version),
    )
    .await;
    assert_eq!(first.0, StatusCode::OK);
    let (status, body) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &general(w.version),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone()),
        (StatusCode::CONFLICT, json!("stale"))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn only_editors_of_the_view_save_it(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let body = general(w.version);
    let path = "/projects/P/views/V";
    assert_eq!(
        send(&app, "PUT", path, None, &body).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        send(&app, "PUT", path, Some(&w.member), &body).await.0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        send(&app, "PUT", path, Some(&w.outsider), &body).await.0,
        StatusCode::FORBIDDEN
    );
    // Not shown in R (a private project the outsider cannot see): not found.
    assert_eq!(
        send(&app, "PUT", "/projects/R/views/V", Some(&w.outsider), &body)
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send(
            &app,
            "PUT",
            "/projects/P/views/NOPE",
            Some(&w.publisher),
            &body
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn projects_and_editors_are_checked(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let path = "/projects/P/views/V";
    // A new project where the caller does not publish (M stays: already listed).
    project(&db, "X", true).await;
    let mut body = general(w.version);
    body["projects"] = json!(["M", "X"]);
    let (status, res) = send(&app, "PUT", path, Some(&w.publisher), &body).await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_projects"))
    );
    // An editor outside the view's project.
    let stranger = user(&db, "stranger@mapx.test").await;
    let mut body = general(w.version);
    body["editors"] = json!([stranger.to_string()]);
    let (status, res) = send(&app, "PUT", path, Some(&w.publisher), &body).await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_editors"))
    );
    // A member of P may be an editor; the member then saves it.
    let mut body = general(w.version);
    body["editors"] = json!([w.member_id.to_string()]);
    let (status, saved) = send(&app, "PUT", path, Some(&w.publisher), &body).await;
    assert_eq!(status, StatusCode::OK);
    let mut again = general(0);
    again["versionId"] = saved["view"]["versionId"].clone();
    again["projects"] = json!(["M", "R"]);
    let (status, res) = send(&app, "PUT", path, Some(&w.member), &again).await;
    assert_eq!(status, StatusCode::OK, "{res}");
    // A broken body.
    let mut body = general(w.version);
    body["title"] = json!({ "fr": "Lacs" });
    let (status, res) = send(&app, "PUT", path, Some(&w.member), &body).await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("title_required"))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_editor_reads_its_lists(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let path = "/projects/P/views/V/edit";
    let (status, body) = get(&app, path, Some(&w.publisher)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["view"]["data"]["title"]["en"], "Old");
    assert_eq!(body["editors"], json!([]));
    // Members of P with their address, for a publisher of P.
    let emails: Vec<&str> = body["members"]
        .as_array()
        .expect("members")
        .iter()
        .filter_map(|m| m["email"].as_str())
        .collect();
    assert_eq!(emails, ["member@mapx.test", "publisher@mapx.test"]);
    // Projects: where the publisher publishes (P, R), and M, already listed.
    let ids: Vec<&str> = body["projects"]
        .as_array()
        .expect("projects")
        .iter()
        .filter_map(|p| p["id"].as_str())
        .collect();
    assert_eq!(ids, ["M", "P", "R"]);
    // Others: as for the save.
    assert_eq!(
        get(&app, path, Some(&w.member)).await.0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(get(&app, path, None).await.0, StatusCode::UNAUTHORIZED);
    // A member made editor sees ids, not addresses.
    let mut body = general(w.version);
    body["editors"] = json!([w.member_id.to_string()]);
    assert_eq!(
        send(
            &app,
            "PUT",
            "/projects/P/views/V",
            Some(&w.publisher),
            &body
        )
        .await
        .0,
        StatusCode::OK
    );
    let (status, body) = get(&app, path, Some(&w.member)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["members"], json!([]));
    let mut ids: Vec<String> = vec![w.member_id.to_string(), w.publisher_id.to_string()];
    ids.sort();
    assert_eq!(body["editors"], json!(ids));
}
