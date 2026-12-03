// SPDX-License-Identifier: GPL-3.0-or-later
//! Zartigl views (`vz`, docs/views.md, "Zartigl views"): created empty by a
//! publisher, their layer and settings (`data.zartigl`) saved by the editor
//! and checked by the API.

mod common;

use axum::http::StatusCode;
use common::{app, get, member, project, send, session, user};
use serde_json::{Value, json};
use sqlx::PgPool;

async fn created(app: &axum::Router, cookie: &str) -> (String, String) {
    let body = json!({ "type": "vz", "title": { "en": "Currents" } });
    let (status, res) = send(app, "POST", "/projects/P/views", Some(cookie), &body).await;
    assert_eq!(status, StatusCode::CREATED, "{res}");
    let id = res["id"].as_str().expect("id").to_owned();
    let (_, form) = get(app, &format!("/projects/P/views/{id}/edit"), Some(cookie)).await;
    let version = form["view"]["versionId"]
        .as_str()
        .expect("version")
        .to_owned();
    (id, version)
}

fn config() -> Value {
    json!({
        "layer": "ocean-current-velocity",
        "source": "auto",
        "timeRange": { "trailing": "P1M" },
        "depth": 0,
        "geoVideo": { "autoplay": false, "loop": true, "stepsPerSecond": 4 },
        "style": {
            "palette": "thermal",
            "reversePalette": false,
            "renderMode": "raster+particles",
            "particles": { "density": 0.03, "speed": 1, "grade": "vibrant",
                           "backdrop": { "enabled": true, "color": "#000000", "opacity": 0.3 } },
            "raster": { "opacity": 0.9, "logScale": false, "colorDomain": [0, 2],
                        "alphaFadeCurve": "linear" }
        }
    })
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_publisher_creates_a_zartigl_view_and_saves_its_layer(db: PgPool) {
    project(&db, "P", true).await;
    let publisher = user(&db, "publisher@mapx.test").await;
    member(&db, "P", publisher, "publisher").await;
    let cookie = session(&db, publisher).await;
    let app = app(db.clone());
    let (id, version) = created(&app, &cookie).await;
    let path = format!("/projects/P/views/{id}");
    let (status, res) = send(
        &app,
        "PUT",
        &path,
        Some(&cookie),
        &json!({ "versionId": version, "zartigl": config() }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    let (_, form) = get(&app, &format!("{path}/edit"), Some(&cookie)).await;
    assert_eq!(form["view"]["type"], "vz");
    assert_eq!(form["view"]["data"]["zartigl"], config());
    assert_eq!(form["view"]["data"]["title"], json!({ "en": "Currents" }));
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_zartigl_config_is_checked(db: PgPool) {
    project(&db, "P", true).await;
    let publisher = user(&db, "publisher@mapx.test").await;
    member(&db, "P", publisher, "publisher").await;
    let cookie = session(&db, publisher).await;
    let app = app(db.clone());
    let (id, version) = created(&app, &cookie).await;
    let path = format!("/projects/P/views/{id}");
    let bad = |patch: Value| {
        let mut c = config();
        if let (Some(c), Some(p)) = (c.as_object_mut(), patch.as_object()) {
            for (k, v) in p {
                c.insert(k.clone(), v.clone());
            }
        }
        c
    };
    for sent in [
        json!({ "source": "auto" }),
        bad(json!({ "layer": "" })),
        bad(json!({ "layer": "a b<script>" })),
        bad(json!({ "depth": "deep" })),
        bad(json!({ "timeRange": { "trailing": "one month" } })),
        bad(json!({ "geoVideo": { "stepsPerSecond": 1000 } })),
        bad(json!({ "style": { "renderMode": "dots" } })),
        bad(json!({ "style": { "palette": "Thermal!" } })),
        bad(json!({ "style": { "raster": { "opacity": "x".repeat(200) } } })),
        bad(json!({ "unknown": 1 })),
    ] {
        let (status, res) = send(
            &app,
            "PUT",
            &path,
            Some(&cookie),
            &json!({ "versionId": version, "zartigl": sent }),
        )
        .await;
        assert_eq!(
            (status, res["error"].clone()),
            (StatusCode::BAD_REQUEST, json!("bad_zartigl")),
            "{sent}"
        );
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn only_zartigl_views_take_a_zartigl_config(db: PgPool) {
    project(&db, "P", true).await;
    let publisher = user(&db, "publisher@mapx.test").await;
    member(&db, "P", publisher, "publisher").await;
    let cookie = session(&db, publisher).await;
    let app = app(db.clone());
    let body = json!({ "type": "vt", "title": { "en": "Lakes" } });
    let (_, res) = send(&app, "POST", "/projects/P/views", Some(&cookie), &body).await;
    let id = res["id"].as_str().expect("id").to_owned();
    let (_, form) = get(&app, &format!("/projects/P/views/{id}/edit"), Some(&cookie)).await;
    let version = form["view"]["versionId"].as_str().expect("version");
    let (status, res) = send(
        &app,
        "PUT",
        &format!("/projects/P/views/{id}"),
        Some(&cookie),
        &json!({ "versionId": version, "zartigl": config() }),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_zartigl"))
    );
}
