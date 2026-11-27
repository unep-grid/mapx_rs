// SPDX-License-Identifier: GPL-3.0-or-later
//! Project settings (docs/projects.md, "Settings"): read and saved by the
//! project's admins (root included), validated as legacy MapX did, against a
//! fresh migrated database per test.

mod common;

use axum::http::StatusCode;
use common::{
    ROOT_ID, app, app_with, get, member, project, project_with, send, session, user, user_with_id,
};
use serde_json::{Value, json};
use sqlx::PgPool;

struct World {
    root: String,
    admin: String,
    publisher: String,
}

/// P: public, with an admin and a publisher. OTHER: titled "Taken" / "Pris".
async fn world(db: &PgPool) -> World {
    project(db, "P", true).await;
    project_with(
        db,
        "OTHER",
        true,
        common::ProjectSpec {
            title_en: "Taken",
            title_fr: Some("Pris"),
            active: true,
            ..common::ProjectSpec::default()
        },
    )
    .await;
    sqlx::query!("update projects set alias = 'used' where id = 'OTHER'")
        .execute(db)
        .await
        .expect("alias");
    let root = user_with_id(db, ROOT_ID, "root@mapx.test").await;
    let admin = user(db, "admin@mapx.test").await;
    let publisher = user(db, "publisher@mapx.test").await;
    member(db, "P", admin, "admin").await;
    member(db, "P", publisher, "publisher").await;
    World {
        root: session(db, root).await,
        admin: session(db, admin).await,
        publisher: session(db, publisher).await,
    }
}

/// A complete, valid settings body.
fn valid(modified_at: &Value) -> Value {
    json!({
        "title": { "en": "  Alps  ", "fr": "Alpes", "de": "" },
        "description": { "en": "Mountains", "fr": "Montagnes" },
        "topics": ["environment", "elevation"],
        "alias": "alps",
        "orgName": "UNEP/GRID",
        "orgContactName": "Desk",
        "orgContactEmail": "desk@example.org",
        "termsOfUse": "CC BY 4.0",
        "theme": "color_dark",
        "countries": ["CHE", "FRA"],
        "mapPosition": {
            "z": 5.5, "lat": 46.2, "lng": 6.1, "pitch": 10, "bearing": -20,
            "n": 48.0, "s": 44.0, "e": 11.0, "w": 2.0,
            "fitToBounds": true, "useMaxBounds": false
        },
        "mapProjection": { "name": "globe", "disableGlobe": false },
        "mapBoundaryType": "wmo",
        "isPublic": false,
        "allowJoin": true,
        "modifiedAt": modified_at,
    })
}

#[sqlx::test(migrations = "../../migrations")]
async fn admins_read_and_save_the_settings(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let (status, before) = get(&app, "/projects/P/settings", Some(&w.admin)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(before["title"], json!({}));
    assert_eq!(before["mapBoundaryType"], "un");
    assert_eq!(before["mapProjection"], Value::Null);

    let (status, saved) = send(
        &app,
        "PUT",
        "/projects/P/settings",
        Some(&w.admin),
        &valid(&before["modifiedAt"]),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    // Texts trimmed, blank languages dropped.
    assert_eq!(saved["title"], json!({ "en": "Alps", "fr": "Alpes" }));
    assert_eq!(saved["alias"], "alps");
    assert_eq!(saved["countries"], json!(["CHE", "FRA"]));
    assert_eq!(saved["mapPosition"]["bearing"], -20.0);
    assert_eq!(
        saved["mapProjection"],
        json!({ "name": "globe", "disableGlobe": false })
    );
    assert_eq!(saved["isPublic"], false);
    assert!(saved["modifiedAt"].is_string());
    assert_ne!(saved["modifiedAt"], before["modifiedAt"]);

    // Read back as saved, and seen in the project list.
    let (_, again) = get(&app, "/projects/P/settings", Some(&w.admin)).await;
    assert_eq!(again, saved);
    let (_, item) = get(&app, "/projects/P", Some(&w.admin)).await;
    assert_eq!(item["title"], json!({ "en": "Alps", "fr": "Alpes" }));
    assert_eq!(item["isPublic"], false);
    assert_eq!(item["allowJoin"], true);
    assert_eq!(item["mapBoundaryType"], "wmo");
    assert_eq!(item["countries"], json!(["CHE", "FRA"]));
    assert_eq!(item["mapProjection"], saved["mapProjection"]);
    assert_eq!(item["mapPosition"], saved["mapPosition"]);
    assert_eq!(item["theme"], "color_dark");
}

#[sqlx::test(migrations = "../../migrations")]
async fn only_admins_and_root_reach_the_settings(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let (_, current) = get(&app, "/projects/P/settings", Some(&w.root)).await;
    assert_eq!(current["id"], "P", "root, not a member");
    let body = valid(&current["modifiedAt"]);
    for (who, cookie, status, error) in [
        (
            "anonymous",
            None,
            StatusCode::UNAUTHORIZED,
            "sign_in_required",
        ),
        (
            "publisher",
            Some(w.publisher.as_str()),
            StatusCode::FORBIDDEN,
            "forbidden",
        ),
    ] {
        assert_eq!(
            get(&app, "/projects/P/settings", cookie).await,
            (status, json!({ "error": error })),
            "{who} reads"
        );
        assert_eq!(
            send(&app, "PUT", "/projects/P/settings", cookie, &body).await,
            (status, json!({ "error": error })),
            "{who} saves"
        );
    }
    assert_eq!(
        get(&app, "/projects/NOPE/settings", Some(&w.root)).await.0,
        StatusCode::NOT_FOUND
    );
    let (status, _) = send(&app, "PUT", "/projects/P/settings", Some(&w.root), &body).await;
    assert_eq!(status, StatusCode::OK, "root saves");
}

#[sqlx::test(migrations = "../../migrations")]
async fn invalid_settings_are_refused_field_by_field(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let (_, current) = get(&app, "/projects/P/settings", Some(&w.admin)).await;
    let base = valid(&current["modifiedAt"]);
    let long = "x".repeat(151);
    let cases: Vec<(&str, Value, &str, &str)> = vec![
        ("title", json!({ "fr": "Alpes" }), "title.en", "required"),
        ("title", json!({ "en": long }), "title.en", "too_long"),
        ("title", json!({ "en": "TAKEN" }), "title.en", "taken"),
        (
            "title",
            json!({ "en": "Alps", "fr": "pris" }),
            "title.fr",
            "taken",
        ),
        (
            "title",
            json!({ "en": "Alps", "xx": "?" }),
            "title.xx",
            "unknown_language",
        ),
        (
            "description",
            json!({ "en": " " }),
            "description.en",
            "required",
        ),
        (
            "topics",
            json!(["environment", "astrology"]),
            "topics",
            "invalid",
        ),
        ("alias", json!("Bad Alias"), "alias", "invalid"),
        ("alias", json!("used"), "alias", "taken"),
        (
            "orgContactEmail",
            json!("nobody"),
            "orgContactEmail",
            "invalid",
        ),
        ("theme", json!("no_such_theme"), "theme", "invalid"),
        ("countries", json!(["CHE", "ch"]), "countries", "invalid"),
        (
            "mapPosition",
            json!({ "z": 30, "lat": 0, "lng": 0 }),
            "mapPosition.z",
            "invalid",
        ),
        (
            "mapPosition",
            json!({ "z": 3, "lat": 95, "lng": 0 }),
            "mapPosition.lat",
            "invalid",
        ),
        (
            "mapProjection",
            json!({ "name": "polar", "disableGlobe": false }),
            "mapProjection.name",
            "invalid",
        ),
        (
            "mapBoundaryType",
            json!("disputed"),
            "mapBoundaryType",
            "invalid",
        ),
    ];
    for (key, value, field, code) in cases {
        let mut body = base.clone();
        body[key] = value.clone();
        let (status, answer) =
            send(&app, "PUT", "/projects/P/settings", Some(&w.admin), &body).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{key} = {value}");
        assert_eq!(answer["error"], "invalid", "{key} = {value}");
        assert_eq!(answer["fields"][field], code, "{key} = {value}: {answer}");
    }
    // Nothing was saved.
    let (_, after) = get(&app, "/projects/P/settings", Some(&w.admin)).await;
    assert_eq!(after, current);
    // An empty alias clears it; the project's own title is not "taken".
    let mut body = base.clone();
    body["alias"] = json!("");
    let (status, saved) = send(&app, "PUT", "/projects/P/settings", Some(&w.admin), &body).await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["alias"], Value::Null);
    body["modifiedAt"] = saved["modifiedAt"].clone();
    assert_eq!(
        send(&app, "PUT", "/projects/P/settings", Some(&w.admin), &body)
            .await
            .0,
        StatusCode::OK,
        "same title again"
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_save_over_a_newer_version_is_refused(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let (_, current) = get(&app, "/projects/P/settings", Some(&w.admin)).await;
    let body = valid(&current["modifiedAt"]);
    assert_eq!(
        send(&app, "PUT", "/projects/P/settings", Some(&w.admin), &body)
            .await
            .0,
        StatusCode::OK
    );
    // A second admin still holding the first version.
    assert_eq!(
        send(&app, "PUT", "/projects/P/settings", Some(&w.root), &body).await,
        (StatusCode::CONFLICT, json!({ "error": "conflict" }))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_default_project_stays_public(db: PgPool) {
    let w = world(&db).await;
    let app = app_with(db, &[ROOT_ID], Some("P"));
    let (_, current) = get(&app, "/projects/P/settings", Some(&w.admin)).await;
    let (status, answer) = send(
        &app,
        "PUT",
        "/projects/P/settings",
        Some(&w.admin),
        &valid(&current["modifiedAt"]),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(answer["fields"]["isPublic"], "default_must_be_public");
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_editor_language_and_a_used_extent_are_required(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let (_, current) = get(&app, "/projects/P/settings", Some(&w.admin)).await;
    let mut body = valid(&current["modifiedAt"]);
    body["language"] = json!("de");
    body["mapPosition"] = json!({ "lat": 1, "lng": 2, "fitToBounds": true, "n": 10 });
    let (status, answer) = send(&app, "PUT", "/projects/P/settings", Some(&w.admin), &body).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        answer["fields"],
        json!({
            "title.de": "required",
            "description.de": "required",
            "mapPosition.s": "required",
            "mapPosition.e": "required",
            "mapPosition.w": "required",
        })
    );
    // French is given: an editor in French saves; a position without zoom is kept.
    body["language"] = json!("fr");
    body["mapPosition"] = json!({ "lat": 1, "lng": 2 });
    let (status, saved) = send(&app, "PUT", "/projects/P/settings", Some(&w.admin), &body).await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(
        saved["mapPosition"],
        json!({ "lat": 1.0, "lng": 2.0, "fitToBounds": false, "useMaxBounds": false })
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn two_projects_never_take_the_same_alias_at_once(db: PgPool) {
    let w = world(&db).await;
    project(&db, "Q", true).await;
    let app = app(db);
    let (_, p) = get(&app, "/projects/P/settings", Some(&w.root)).await;
    let (_, q) = get(&app, "/projects/Q/settings", Some(&w.root)).await;
    let mut body_p = valid(&p["modifiedAt"]);
    let mut body_q = valid(&q["modifiedAt"]);
    body_p["alias"] = json!("same");
    body_q["alias"] = json!("same");
    body_q["title"] = json!({ "en": "Other title" });
    let (a, b) = tokio::join!(
        send(&app, "PUT", "/projects/P/settings", Some(&w.root), &body_p),
        send(&app, "PUT", "/projects/Q/settings", Some(&w.root), &body_q),
    );
    let mut statuses = [a.0, b.0];
    statuses.sort();
    assert_eq!(statuses, [StatusCode::OK, StatusCode::UNPROCESSABLE_ENTITY]);
    let refused = if a.0 == StatusCode::OK { b.1 } else { a.1 };
    assert_eq!(refused["fields"]["alias"], "taken");
}
