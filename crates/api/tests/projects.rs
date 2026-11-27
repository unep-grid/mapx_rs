// SPDX-License-Identifier: GPL-3.0-or-later
//! Project list, one project and favourites (docs/projects.md), against a
//! fresh migrated database per test.

mod common;

use axum::http::StatusCode;
use common::{
    ProjectSpec, ROOT_ID, app, app_with, call, get, member, project_with, session, user,
    user_with_id, view_in,
};
use serde_json::{Value, json};
use sqlx::PgPool;

struct World {
    root: String,
    member: String,
    outsider: String,
}

/// PUB: public, featured, two views, French title. PRIV: private, one
/// member. OLD: public and archived. GONE: public but inactive.
async fn world(db: &PgPool) -> World {
    project_with(
        db,
        "PUB",
        true,
        ProjectSpec {
            title_en: "Oceans",
            title_fr: Some("Océans"),
            description_en: "Marine data",
            org_name: Some("UNEP/GRID"),
            topics: &["oceans", "biota"],
            featured_rank: Some(1000),
            allow_join: true,
            active: true,
            ..ProjectSpec::default()
        },
    )
    .await;
    project_with(
        db,
        "PRIV",
        false,
        ProjectSpec {
            title_en: "Private",
            active: true,
            ..ProjectSpec::default()
        },
    )
    .await;
    project_with(
        db,
        "OLD",
        true,
        ProjectSpec {
            title_en: "Old",
            archived: true,
            active: true,
            ..ProjectSpec::default()
        },
    )
    .await;
    project_with(
        db,
        "GONE",
        true,
        ProjectSpec {
            title_en: "Gone",
            active: false,
            ..ProjectSpec::default()
        },
    )
    .await;
    view_in(db, "V1", "PUB").await;
    view_in(db, "V2", "PUB").await;
    let root = user_with_id(db, ROOT_ID, "root@mapx.test").await;
    let m = user(db, "member@mapx.test").await;
    let outsider = user(db, "visitor@mapx.test").await;
    member(db, "PRIV", m, "publisher").await;
    member(db, "PUB", m, "member").await;
    World {
        root: session(db, root).await,
        member: session(db, m).await,
        outsider: session(db, outsider).await,
    }
}

fn ids(body: &Value) -> Vec<String> {
    let mut ids: Vec<String> = body["projects"]
        .as_array()
        .expect("projects")
        .iter()
        .map(|p| p["id"].as_str().expect("id").to_owned())
        .collect();
    ids.sort();
    ids
}

fn find<'a>(body: &'a Value, id: &str) -> &'a Value {
    body["projects"]
        .as_array()
        .expect("projects")
        .iter()
        .find(|p| p["id"] == id)
        .expect("project in list")
}

#[sqlx::test(migrations = "../../migrations")]
async fn each_caller_lists_the_projects_it_may_see(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let (status, anon) = get(&app, "/projects", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(ids(&anon), ["OLD", "PUB"], "public and active");
    assert_eq!(
        ids(&get(&app, "/projects", Some(&w.outsider)).await.1),
        ["OLD", "PUB"]
    );
    assert_eq!(
        ids(&get(&app, "/projects", Some(&w.member)).await.1),
        ["OLD", "PRIV", "PUB"]
    );
    assert_eq!(
        ids(&get(&app, "/projects", Some(&w.root)).await.1),
        ["GONE", "OLD", "PRIV", "PUB"],
        "root sees inactive ones"
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_list_item_carries_what_the_browser_shows(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let (_, body) = get(&app, "/projects", Some(&w.member)).await;
    let p = find(&body, "PUB");
    assert_eq!(p["title"], json!({ "en": "Oceans", "fr": "Océans" }));
    assert_eq!(p["description"], json!({ "en": "Marine data" }));
    assert_eq!(p["orgName"], "UNEP/GRID");
    assert_eq!(p["topics"], json!(["oceans", "biota"]));
    assert_eq!(p["featuredRank"], 1000);
    assert_eq!(p["archived"], false);
    assert_eq!(p["isPublic"], true);
    assert_eq!(p["allowJoin"], true);
    assert_eq!(p["role"], "member");
    assert_eq!(p["isFavorite"], false);
    assert_eq!(p["viewCount"], 2);
    assert_eq!(p["memberCount"], 1);
    assert_eq!(p["hasLogo"], false);
    assert!(p["createdAt"].is_string());
    // Map settings, as stored (the settings route edits them).
    assert_eq!(p["mapBoundaryType"], "un");
    assert_eq!(p["mapPosition"], Value::Null);
    assert_eq!(p["countries"], json!([]));
    assert_eq!(p["theme"], Value::Null);
    assert_eq!(find(&body, "PRIV")["role"], "publisher");
    assert_eq!(find(&body, "OLD")["archived"], true);
    assert_eq!(find(&body, "OLD")["role"], "guest");
    let (_, root) = get(&app, "/projects", Some(&w.root)).await;
    assert_eq!(find(&root, "PRIV")["role"], "admin");
    assert_eq!(
        find(&root, "PRIV")["isMember"],
        false,
        "root without a membership"
    );
    assert_eq!(find(&body, "PRIV")["isMember"], true);
    assert_eq!(find(&body, "OLD")["isMember"], false);
}

#[sqlx::test(migrations = "../../migrations")]
async fn one_project_reads_like_a_list_item_or_404(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let (status, p) = get(&app, "/projects/PUB", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(p["id"], "PUB");
    assert_eq!(p["role"], "guest");
    for (path, cookie) in [
        ("/projects/PRIV", None),
        ("/projects/GONE", Some(w.member.as_str())),
        ("/projects/NOPE", None),
    ] {
        let (status, body) = get(&app, path, cookie).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{path}");
        assert_eq!(body, json!({ "error": "not_found" }));
    }
    assert_eq!(
        get(&app, "/projects/PRIV", Some(&w.member)).await.1["role"],
        "publisher"
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn favourites_are_set_and_cleared_by_signed_in_users_only(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    assert_eq!(
        call(&app, "PUT", "/projects/PUB/favorite", Some(&w.outsider))
            .await
            .0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        call(&app, "PUT", "/projects/PUB/favorite", Some(&w.outsider))
            .await
            .0,
        StatusCode::NO_CONTENT,
        "idempotent"
    );
    let (_, body) = get(&app, "/projects", Some(&w.outsider)).await;
    assert_eq!(find(&body, "PUB")["isFavorite"], true);
    assert_eq!(find(&body, "OLD")["isFavorite"], false);
    // Stored where legacy MapX kept it.
    let stored = sqlx::query_scalar!(
        "select preferences -> 'favorite_projects' from users where email = 'visitor@mapx.test'"
    )
    .fetch_one(&db)
    .await
    .expect("prefs");
    assert_eq!(stored, Some(json!(["PUB"])));
    assert_eq!(
        call(&app, "DELETE", "/projects/PUB/favorite", Some(&w.outsider))
            .await
            .0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        find(&get(&app, "/projects", Some(&w.outsider)).await.1, "PUB")["isFavorite"],
        false
    );
    // Anonymous: sign in first. Hidden project: does not exist.
    let (status, body) = call(&app, "PUT", "/projects/PUB/favorite", None).await;
    assert_eq!(
        (status, body),
        (
            StatusCode::UNAUTHORIZED,
            json!({ "error": "sign_in_required" })
        )
    );
    assert_eq!(
        call(&app, "PUT", "/projects/PRIV/favorite", Some(&w.outsider))
            .await
            .0,
        StatusCode::NOT_FOUND
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_favourite_keeps_the_other_preferences(db: PgPool) {
    let w = world(&db).await;
    sqlx::query!(
        "update users set preferences = '{\"language\": \"fr\", \"favorite_projects\": [\"OLD\"]}' where email = 'visitor@mapx.test'"
    )
    .execute(&db)
    .await
    .expect("prefs");
    let app = app(db.clone());
    call(&app, "PUT", "/projects/PUB/favorite", Some(&w.outsider)).await;
    let prefs =
        sqlx::query_scalar!("select preferences from users where email = 'visitor@mapx.test'")
            .fetch_one(&db)
            .await
            .expect("prefs");
    assert_eq!(
        prefs,
        json!({ "language": "fr", "favorite_projects": ["OLD", "PUB"] })
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_default_project_is_given_when_the_caller_may_see_it(db: PgPool) {
    let w = world(&db).await;
    let app_pub = app_with(db.clone(), &[ROOT_ID], Some("PUB"));
    let (status, body) = get(&app_pub, "/projects/default", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, json!({ "id": "PUB" }));
    // A private default: given to its members only, null for the others.
    let app_priv = app_with(db.clone(), &[ROOT_ID], Some("PRIV"));
    assert_eq!(
        get(&app_priv, "/projects/default", None).await.1,
        json!({ "id": null })
    );
    assert_eq!(
        get(&app_priv, "/projects/default", Some(&w.member)).await.1,
        json!({ "id": "PRIV" })
    );
    // Not configured, or a project that does not exist: null.
    assert_eq!(
        get(&app(db.clone()), "/projects/default", None).await.1,
        json!({ "id": null })
    );
    let app_none = app_with(db, &[ROOT_ID], Some("NOPE"));
    assert_eq!(
        get(&app_none, "/projects/default", None).await.1,
        json!({ "id": null })
    );
}
