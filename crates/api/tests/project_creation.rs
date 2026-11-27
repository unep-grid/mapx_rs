// SPDX-License-Identifier: GPL-3.0-or-later
//! Project creation (docs/projects.md, "Creation"): root and the configured
//! creators create a project from an English name, as legacy MapX did; the
//! creator is its admin and contact; the project starts private.

mod common;

use axum::http::StatusCode;
use common::{
    CREATOR_ID, ProjectSpec, ROOT_ID, app, get, project_with, send, session, user, user_with_id,
};
use serde_json::json;
use sqlx::PgPool;

struct World {
    root: String,
    creator: String,
    other: String,
}

async fn world(db: &PgPool) -> World {
    project_with(
        db,
        "OLD",
        true,
        ProjectSpec {
            title_en: "Oceans",
            title_fr: Some("Récifs"),
            active: true,
            ..ProjectSpec::default()
        },
    )
    .await;
    let root = user_with_id(db, ROOT_ID, "root@mapx.test").await;
    let creator = user_with_id(db, CREATOR_ID, "creator@mapx.test").await;
    let other = user(db, "other@mapx.test").await;
    World {
        root: session(db, root).await,
        creator: session(db, creator).await,
        other: session(db, other).await,
    }
}

fn is_project_id(id: &str) -> bool {
    let parts: Vec<&str> = id.split('-').collect();
    parts.len() == 6
        && parts[0] == "MX"
        && parts[1..].iter().all(|p| {
            p.len() == 3
                && p.bytes()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
        })
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_creator_makes_a_private_project_and_administers_it(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let (status, body) = get(&app, "/auth/session", Some(&w.creator)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["user"]["isProjectCreator"], true);
    assert_eq!(
        get(&app, "/auth/session", Some(&w.other)).await.1["user"]["isProjectCreator"],
        false
    );
    assert_eq!(
        get(&app, "/auth/session", Some(&w.root)).await.1["user"]["isProjectCreator"],
        true,
        "root creates projects"
    );

    let (status, created) = send(
        &app,
        "POST",
        "/projects",
        Some(&w.creator),
        &json!({ "name": "  Coral reefs  " }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    let id = created["id"].as_str().expect("id").to_owned();
    assert!(is_project_id(&id), "{id}");
    assert_eq!(created["title"], json!({ "en": "Coral reefs" }));
    assert_eq!(created["role"], "admin");
    assert_eq!(created["isPublic"], false);

    let (_, members) = get(&app, &format!("/projects/{id}/members"), Some(&w.creator)).await;
    assert_eq!(
        members["members"],
        json!([{ "id": CREATOR_ID, "email": "creator@mapx.test", "role": "admin", "contact": true }])
    );
    let (_, settings) = get(&app, &format!("/projects/{id}/settings"), Some(&w.creator)).await;
    assert_eq!(settings["mapBoundaryType"], "un");
    assert_eq!(
        settings["mapPosition"],
        json!({ "lat": 0, "lng": 0, "z": 1 })
    );
    // Private: hidden from the others.
    assert_eq!(
        get(&app, &format!("/projects/{id}"), Some(&w.other))
            .await
            .0,
        StatusCode::NOT_FOUND
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn only_creators_and_root_create_and_names_are_checked(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let create = |name: &str| json!({ "name": name });
    assert_eq!(
        send(&app, "POST", "/projects", None, &create("Reefs")).await,
        (
            StatusCode::UNAUTHORIZED,
            json!({ "error": "sign_in_required" })
        )
    );
    assert_eq!(
        send(&app, "POST", "/projects", Some(&w.other), &create("Reefs")).await,
        (StatusCode::FORBIDDEN, json!({ "error": "forbidden" }))
    );
    for (name, status, error) in [
        ("ab", StatusCode::UNPROCESSABLE_ENTITY, "name_length"),
        (
            &"x".repeat(51)[..],
            StatusCode::UNPROCESSABLE_ENTITY,
            "name_length",
        ),
        // Taken in any language, ignoring case.
        ("OCEANS", StatusCode::CONFLICT, "name_taken"),
        ("récifs", StatusCode::CONFLICT, "name_taken"),
    ] {
        assert_eq!(
            send(&app, "POST", "/projects", Some(&w.root), &create(name)).await,
            (status, json!({ "error": error })),
            "{name}"
        );
    }
    assert_eq!(
        send(
            &app,
            "POST",
            "/projects",
            Some(&w.root),
            &create("Root project")
        )
        .await
        .0,
        StatusCode::CREATED
    );
}
