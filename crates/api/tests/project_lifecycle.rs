// SPDX-License-Identifier: GPL-3.0-or-later
//! Project archive, restore and featured rank (docs/projects.md, "Archive"),
//! legacy `setLegacyProject` / `setFeaturedProject`: root and the project
//! creators archive and restore a project they can see; root features one;
//! a featured project is never archived, an archived one never featured.

mod common;

use axum::http::StatusCode;
use common::{
    CREATOR_ID, ProjectSpec, ROOT_ID, app_with, get, member, project_with, send, session, user,
    user_with_id,
};
use serde_json::json;
use sqlx::PgPool;

async fn spec(db: &PgPool, id: &str, is_public: bool, featured: Option<i32>, archived: bool) {
    project_with(
        db,
        id,
        is_public,
        ProjectSpec {
            title_en: id,
            featured_rank: featured,
            archived,
            active: true,
            ..ProjectSpec::default()
        },
    )
    .await;
}

#[sqlx::test(migrations = "../../migrations")]
async fn creators_archive_and_restore_root_features_never_both(db: PgPool) {
    spec(&db, "A", true, None, false).await;
    spec(&db, "F", true, Some(1000), false).await;
    spec(&db, "HIDDEN", false, None, false).await;
    spec(&db, "HOME", true, None, false).await;
    let root = session(&db, user_with_id(&db, ROOT_ID, "root@mapx.test").await).await;
    let creator = session(
        &db,
        user_with_id(&db, CREATOR_ID, "creator@mapx.test").await,
    )
    .await;
    let admin_id = user(&db, "admin@mapx.test").await;
    member(&db, "A", admin_id, "admin").await;
    let admin = session(&db, admin_id).await;
    let app = app_with(db.clone(), &[ROOT_ID], Some("HOME"));
    let archive = |on: bool| json!({ "archived": on });

    // A creator archives a project they can see; the list says so; then restores it.
    let (status, body) = send(
        &app,
        "PUT",
        "/projects/A/archived",
        Some(&creator),
        &archive(true),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body, json!({ "archived": true }));
    let (_, one) = get(&app, "/projects/A", Some(&creator)).await;
    assert_eq!(one["archived"], true);
    // The list marks the default project (its Archive is offered disabled).
    let (_, home) = get(&app, "/projects/HOME", Some(&creator)).await;
    assert_eq!(
        (home["isDefault"].clone(), one["isDefault"].clone()),
        (json!(true), json!(false))
    );
    let (status, _) = send(
        &app,
        "PUT",
        "/projects/A/archived",
        Some(&creator),
        &archive(false),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // An admin of the project is not enough (legacy); a guest must sign in.
    assert_eq!(
        send(
            &app,
            "PUT",
            "/projects/A/archived",
            Some(&admin),
            &archive(true)
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        send(&app, "PUT", "/projects/A/archived", None, &archive(true))
            .await
            .0,
        StatusCode::UNAUTHORIZED
    );
    // A project the creator may not see does not exist for them.
    assert_eq!(
        send(
            &app,
            "PUT",
            "/projects/HIDDEN/archived",
            Some(&creator),
            &archive(true)
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    // Featured: never archived; nor the default project.
    let (status, body) = send(
        &app,
        "PUT",
        "/projects/F/archived",
        Some(&root),
        &archive(true),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone()),
        (StatusCode::CONFLICT, json!("featured"))
    );
    let (status, body) = send(
        &app,
        "PUT",
        "/projects/HOME/archived",
        Some(&root),
        &archive(true),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone()),
        (StatusCode::CONFLICT, json!("default_project"))
    );
    // A bad body.
    assert_eq!(
        send(
            &app,
            "PUT",
            "/projects/A/archived",
            Some(&root),
            &json!({ "archived": "yes" })
        )
        .await
        .0,
        StatusCode::UNPROCESSABLE_ENTITY
    );

    // Root features a project (at the end of the featured ones unless a rank is given), then not.
    let (status, body) = send(
        &app,
        "PUT",
        "/projects/A/featured",
        Some(&root),
        &json!({ "featured": true }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body, json!({ "featuredRank": 2000 }));
    let (_, body) = send(
        &app,
        "PUT",
        "/projects/A/featured",
        Some(&root),
        &json!({ "featured": true, "rank": 10 }),
    )
    .await;
    assert_eq!(body, json!({ "featuredRank": 10 }));
    let (_, body) = send(
        &app,
        "PUT",
        "/projects/A/featured",
        Some(&root),
        &json!({ "featured": false }),
    )
    .await;
    assert_eq!(body, json!({ "featuredRank": null }));
    // Only root features; an archived project never.
    assert_eq!(
        send(
            &app,
            "PUT",
            "/projects/A/featured",
            Some(&creator),
            &json!({ "featured": true })
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    send(
        &app,
        "PUT",
        "/projects/A/archived",
        Some(&root),
        &archive(true),
    )
    .await;
    let (status, body) = send(
        &app,
        "PUT",
        "/projects/A/featured",
        Some(&root),
        &json!({ "featured": true }),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone()),
        (StatusCode::CONFLICT, json!("archived"))
    );
    assert_eq!(
        send(
            &app,
            "PUT",
            "/projects/A/featured",
            Some(&root),
            &json!({ "featured": true, "rank": -1 })
        )
        .await
        .0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
}
