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
    let (_, read) = get(&app, "/projects/P/views/V", Some(&w.publisher)).await;
    let view = &read["view"];
    assert_eq!(view["versionId"], body["versionId"]);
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
    again["versionId"] = saved["versionId"].clone();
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
async fn a_view_is_edited_in_its_own_project_only(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    // Shown in R, where the publisher also publishes: read there, not edited.
    let mut body = general(w.version);
    body["projects"] = json!(["M", "R"]);
    let (status, _) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &body,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, read) = get(&app, "/projects/P/views/V", Some(&w.publisher)).await;
    let version: i64 = read["view"]["versionId"]
        .as_str()
        .and_then(|s| s.parse().ok())
        .expect("id");
    assert_eq!(
        get(&app, "/projects/R/views/V", Some(&w.publisher)).await.0,
        StatusCode::OK
    );
    for (method, path) in [
        ("GET", "/projects/R/views/V/edit"),
        ("PUT", "/projects/R/views/V"),
    ] {
        let (status, _) = send(&app, method, path, Some(&w.publisher), &general(version)).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{method} {path}");
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn stored_entries_the_form_does_not_show_are_kept(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    // A legacy title with a non-text entry; an editor who left the project.
    let gone = user(&db, "gone@mapx.test").await;
    sqlx::query!(
        r#"update view_versions set data = data || '{"title": {"en": "Old", "fr": 3}}' where id = $1"#,
        w.version
    )
    .execute(&db)
    .await
    .expect("title");
    sqlx::query!(
        "insert into view_version_editors (version_id, user_id) values ($1, $2)",
        w.version,
        gone
    )
    .execute(&db)
    .await
    .expect("editor");
    // The form sends what it shows: the grant comes back, the title texts only.
    let mut body = general(w.version);
    body["editors"] = json!([gone.to_string()]);
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &body,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    // The grant stays, but the form names no one outside the project.
    let gone_id = gone.to_string();
    let (_, form) = get(&app, "/projects/P/views/V/edit", Some(&w.publisher)).await;
    let ex = form["editors"]
        .as_array()
        .expect("editors")
        .iter()
        .find(|e| e["id"] == gone_id.as_str())
        .cloned()
        .expect("granted");
    assert_eq!(ex["email"], Value::Null);
    let (_, read) = get(&app, "/projects/P/views/V", Some(&w.publisher)).await;
    assert_eq!(
        read["view"]["data"]["title"],
        json!({ "en": "Lakes", "fr": "Lacs" }),
        "a text sent replaces the stored entry"
    );
    let mut body = general(0);
    body["versionId"] = res["versionId"].clone();
    body["title"] = json!({ "en": "Lakes" });
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &body,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    let (_, read) = get(&app, "/projects/P/views/V", Some(&w.publisher)).await;
    assert_eq!(read["view"]["data"]["title"], json!({ "en": "Lakes" }));
    // A non-text entry stays through a save that does not send it.
    let id: i64 = res["versionId"]
        .as_str()
        .and_then(|s| s.parse().ok())
        .expect("id");
    sqlx::query!(
        r#"update view_versions set data = jsonb_set(data, '{title,fr}', '3') where id = $1"#,
        id
    )
    .execute(&db)
    .await
    .expect("title");
    let mut body = general(id);
    body["title"] = json!({ "en": "Lakes" });
    let (status, _) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &body,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, read) = get(&app, "/projects/P/views/V", Some(&w.publisher)).await;
    assert_eq!(
        read["view"]["data"]["title"],
        json!({ "en": "Lakes", "fr": 3 })
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_editor_reads_the_selection_only(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let path = "/projects/P/views/V/edit";
    let (status, body) = get(&app, path, Some(&w.publisher)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["view"]["data"]["title"]["en"], "Old");
    assert_eq!(body["editors"], json!([]));
    // Only the projects the view lists (M), with their title.
    assert_eq!(body["projects"], json!([{ "id": "M", "title": {} }]));
    assert!(body.get("members").is_none());
    // Only the keys the form reads leave the server.
    let keys: Vec<&String> = body["view"]["data"]
        .as_object()
        .expect("data")
        .keys()
        .collect();
    assert_eq!(keys, ["projects", "style", "title"]);
    assert_eq!(
        get(&app, path, Some(&w.member)).await.0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(get(&app, path, None).await.0, StatusCode::UNAUTHORIZED);
    // A member made editor: read with an address by a publisher, by id by the member.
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
    let (_, by_publisher) = get(&app, path, Some(&w.publisher)).await;
    let emails: Vec<Value> = by_publisher["editors"]
        .as_array()
        .expect("editors")
        .iter()
        .map(|e| e["email"].clone())
        .collect();
    assert_eq!(
        emails,
        [json!("publisher@mapx.test"), json!("member@mapx.test")],
    );
    let (status, by_member) = get(&app, path, Some(&w.member)).await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        by_member["editors"]
            .as_array()
            .expect("editors")
            .iter()
            .all(|e| e["email"].is_null())
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_pickers_search_the_server(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    sqlx::query!(
        r#"update projects set title = '{"en": "Rivers", "fr": "Rivières"}' where id = 'R'"#
    )
    .execute(&db)
    .await
    .expect("title");
    // Projects: where the publisher publishes (R; not P, the view's own; not
    // M, a member there), by id or any title, case-insensitive.
    let projects = |body: &Value| -> Vec<String> {
        body["projects"]
            .as_array()
            .expect("projects")
            .iter()
            .filter_map(|p| p["id"].as_str().map(str::to_owned))
            .collect()
    };
    let base = "/projects/P/views/V/edit/projects";
    let (status, body) = get(&app, base, Some(&w.publisher)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(projects(&body), ["R"]);
    let (_, body) = get(&app, &format!("{base}?q=RIVI%C3%88"), Some(&w.publisher)).await;
    assert_eq!(projects(&body), ["R"]);
    let (_, body) = get(&app, &format!("{base}?q=lakes"), Some(&w.publisher)).await;
    assert_eq!(projects(&body), Vec::<String>::new());
    // Many projects: 20 at most.
    for i in 0..25 {
        let id = format!("X{i:02}");
        project(&db, &id, false).await;
        member(&db, &id, w.publisher_id, "admin").await;
    }
    let (_, body) = get(&app, base, Some(&w.publisher)).await;
    assert_eq!(projects(&body).len(), 20);
    let long = "x".repeat(101);
    assert_eq!(
        get(&app, &format!("{base}?q={long}"), Some(&w.publisher))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    // Members of P, by address, for its publishers only.
    let base = "/projects/P/views/V/edit/members";
    let (status, body) = get(&app, &format!("{base}?q=MEM"), Some(&w.publisher)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(
        body["members"],
        json!([{ "id": w.member_id.to_string(), "email": "member@mapx.test", "role": "member" }])
    );
    assert_eq!((&body["total"], &body["next"]), (&json!(1), &Value::Null));
    // Roles count what the text matches, whatever the role asked; pages follow.
    let (_, body) = get(&app, &format!("{base}?role=publisher"), Some(&w.publisher)).await;
    let total = body["total"].as_i64().expect("total");
    assert!(total >= 1, "{body}");
    assert_eq!(body["roles"]["publisher"], total);
    assert_eq!(body["roles"]["member"], 1);
    assert!(
        body["members"]
            .as_array()
            .expect("members")
            .iter()
            .all(|m| m["role"] == "publisher")
    );
    let (_, body) = get(&app, &format!("{base}?offset=1"), Some(&w.publisher)).await;
    let all = body["total"].as_i64().expect("total");
    let listed = i64::try_from(body["members"].as_array().expect("members").len());
    assert_eq!(listed, Ok((all - 1).min(20)));
    for bad in ["role=owner", "offset=-1", "offset=many"] {
        let (status, _) = get(&app, &format!("{base}?{bad}"), Some(&w.publisher)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
    }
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
    assert_eq!(
        get(&app, base, Some(&w.member)).await.0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        get(&app, base, Some(&w.outsider)).await.0,
        StatusCode::FORBIDDEN
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn listed_projects_the_caller_does_not_see_keep_no_title(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    project(&db, "S", false).await;
    sqlx::query!("update projects set title = '{\"en\": \"Secret\"}' where id in ('S', 'M')")
        .execute(&db)
        .await
        .expect("titles");
    sqlx::query!(
        r#"update view_versions set data = data || '{"projects": ["M", "S"]}' where id = $1"#,
        w.version
    )
    .execute(&db)
    .await
    .expect("projects");
    let (_, body) = get(&app, "/projects/P/views/V/edit", Some(&w.publisher)).await;
    assert_eq!(
        body["projects"],
        json!([{ "id": "M", "title": { "en": "Secret" } }, { "id": "S", "title": {} }])
    );
    // An inactive project where the publisher publishes is not offered.
    project(&db, "Z", false).await;
    member(&db, "Z", w.publisher_id, "publisher").await;
    sqlx::query!("update projects set is_active = false where id = 'Z'")
        .execute(&db)
        .await
        .expect("inactive");
    let (_, body) = get(
        &app,
        "/projects/P/views/V/edit/projects?q=z",
        Some(&w.publisher),
    )
    .await;
    assert_eq!(body["projects"], json!([]));
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_form_names_the_author(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let (_, form) = get(&app, "/projects/P/views/V/edit", Some(&w.publisher)).await;
    assert_eq!(form["author"], json!("publisher@mapx.test"));
}

#[sqlx::test(migrations = "../../migrations")]
async fn members_follow_pages(db: PgPool) {
    let w = world(&db).await;
    for i in 0..25 {
        let id = user(&db, &format!("page{i:02}@mapx.test")).await;
        member(&db, "P", id, "member").await;
    }
    let app = app(db.clone());
    let base = "/projects/P/views/V/edit/members?q=page";
    let (_, first) = get(&app, base, Some(&w.publisher)).await;
    assert_eq!((&first["total"], &first["next"]), (&json!(25), &json!(20)));
    let next = first["next"].as_i64().expect("next");
    let (_, second) = get(&app, &format!("{base}&offset={next}"), Some(&w.publisher)).await;
    assert_eq!(second["next"], Value::Null);
    let emails = |page: &Value| -> Vec<String> {
        page["members"]
            .as_array()
            .expect("members")
            .iter()
            .map(|m| m["email"].as_str().expect("email").to_owned())
            .collect()
    };
    let mut all = emails(&first);
    all.extend(emails(&second));
    let expected: Vec<String> = (0..25).map(|i| format!("page{i:02}@mapx.test")).collect();
    assert_eq!(all, expected);
}
