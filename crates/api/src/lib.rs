// SPDX-License-Identifier: GPL-3.0-or-later
//! MapX HTTP API: router construction.

use axum::{Json, Router, routing::get};
use serde_json::{Value, json};

pub mod auth;
pub mod authz;
pub mod hosted;
mod invitations;
mod members;
mod metadata_check;
mod project_create;
mod project_delete;
mod project_lifecycle;
mod project_mail;
pub mod project_settings;
pub mod projects;
pub mod s3;
pub mod search;
pub mod source_edit_ws;
mod source_preview;
mod source_search;
mod source_table;
mod tiles;
pub mod upload;
mod view_classes;
pub mod view_edit;
mod view_lifecycle;
mod view_meta;
mod view_raster;
mod view_source;
mod view_style;
mod view_table;
mod views;
mod views_state;

/// API configuration, read once at start-up.
#[derive(Debug, Clone, Default)]
pub struct Config {
    /// Proxy to the MapX asset store; `None` answers 503 on `/s3`.
    pub s3: Option<s3::S3Proxy>,
    /// Login, sessions and roles; `None` answers 503 on `/auth` and `/projects`.
    pub auth: Option<auth::Auth>,
    /// Project opened when the URL names none (`MAPX_PROJECT_DEFAULT`).
    pub default_project: Option<String>,
    /// Public URL of the app (`MAPX_APP_URL`), for links in mails.
    pub app_url: Option<String>,
    /// Meilisearch (`MAPX_SEARCH_URL`, `MAPX_SEARCH_KEY`); `None` answers 503 on `/search`.
    pub search: Option<search::Search>,
    /// Uploads (`MAPX_UPLOAD_DIR`); `None` answers 503 on `/projects/{p}/uploads`.
    pub upload: Option<upload::Uploads>,
    /// Object store of hosted files (`MAPX_S3_ENDPOINT`); `None` answers 503 on their reads.
    pub objects: Option<hosted::Objects>,
}

/// Build the API router.
pub fn router(config: Config) -> Router {
    Router::new()
        .route("/health", get(health))
        .merge(s3::routes(config.s3))
        .merge(projects::routes(
            config.auth.clone(),
            config.default_project,
            config.app_url,
        ))
        .merge(search::routes(
            config.search,
            config.auth.as_ref().map(|a| a.db().clone()),
        ))
        .merge(upload::routes(config.auth.clone(), config.upload))
        .merge(hosted::routes(config.auth.clone(), config.objects))
        .merge(auth::routes(config.auth))
}

async fn health() -> Json<Value> {
    Json(json!({ "status": "ok", "version": mapx_core::VERSION }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request, http::StatusCode};
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    #[tokio::test]
    async fn health_reports_ok_and_version() {
        let res = router(Config::default())
            .oneshot(
                Request::get("/health")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(res.status(), StatusCode::OK);
        let body = res.into_body().collect().await.expect("body").to_bytes();
        let v: Value = serde_json::from_slice(&body).expect("json");
        assert_eq!(v["status"], "ok");
        assert_eq!(v["version"], mapx_core::VERSION);
    }

    #[tokio::test]
    async fn unknown_route_is_404() {
        let res = router(Config::default())
            .oneshot(Request::get("/nope").body(Body::empty()).expect("request"))
            .await
            .expect("response");
        assert_eq!(res.status(), StatusCode::NOT_FOUND);
    }
}
