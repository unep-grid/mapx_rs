// SPDX-License-Identifier: GPL-3.0-or-later
//! Shared helpers of the API integration tests: the router with a test auth
//! service, GET requests, and rows (users, projects, members, sessions)
//! written with typed queries. Each test binary uses part of them.
#![allow(dead_code)]

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use http_body_util::BodyExt;
use std::sync::{Arc, Mutex};

use mapx_api::auth::mail::{Mail, Mailer};
use mapx_api::auth::{Auth, Limits, secret};
use mapx_api::{Config, router};
use serde_json::Value;
use sqlx::PgPool;
use tower::ServiceExt;

/// Id of the root user of `world`.
pub const ROOT_ID: i64 = 42;
/// Id of a project creator (`MAPX_PROJECT_CREATOR_IDS`) in every test app.
pub const CREATOR_ID: i64 = 43;
/// Id of a developer (`MAPX_DEVELOPER_IDS`) in every test app.
#[allow(dead_code)]
pub const DEVELOPER_ID: i64 = 44;

pub fn app(db: PgPool) -> Router {
    app_with_roots(db, &[ROOT_ID])
}

pub fn app_with_roots(db: PgPool, roots: &[i64]) -> Router {
    app_with(db, roots, None)
}

/// The router with root ids and a default project (`MAPX_PROJECT_DEFAULT`).
pub fn app_with(db: PgPool, roots: &[i64], default_project: Option<&str>) -> Router {
    app_and_outbox(db, roots, default_project).0
}

/// Mails sent by the API (an in-memory outbox).
pub type Outbox = Arc<Mutex<Vec<Mail>>>;

/// The router (app URL `http://app.test`) and its outbox.
pub fn app_and_outbox(
    db: PgPool,
    roots: &[i64],
    default_project: Option<&str>,
) -> (Router, Outbox) {
    let (mailer, outbox) = Mailer::outbox();
    let auth = Auth::new(db, &[7u8; 32], mailer, Limits::default(), false)
        .expect("auth")
        .with_roots(roots.iter().copied())
        .with_creators([CREATOR_ID])
        .with_developers([DEVELOPER_ID]);
    let app = router(Config {
        s3: None,
        auth: Some(auth),
        default_project: default_project.map(str::to_owned),
        app_url: Some("http://app.test".to_owned()),
        search: None,
        upload: None,
        objects: None,
    });
    (app, outbox)
}

/// The URL of the test database of `db` (GDAL connects on its own), from `DATABASE_URL`.
pub fn database_url(db: &PgPool) -> String {
    let base = std::env::var("DATABASE_URL").expect("DATABASE_URL");
    let mut url = url::Url::parse(&base).expect("DATABASE_URL");
    let name = db
        .connect_options()
        .get_database()
        .expect("test database")
        .to_owned();
    url.set_path(&format!("/{name}"));
    url.to_string()
}

/// The router with uploads into `dir` (files) and the test database (GDAL).
pub fn app_with_uploads(db: PgPool, uploads: mapx_api::upload::Uploads) -> Router {
    app_with_hosted(db, uploads, None)
}

/// [`app_with_uploads`] with an object store for hosted files (docs/hosted.md).
pub fn app_with_hosted(
    db: PgPool,
    uploads: mapx_api::upload::Uploads,
    objects: Option<mapx_api::hosted::Objects>,
) -> Router {
    let (mailer, _) = Mailer::outbox();
    let auth = Auth::new(db, &[7u8; 32], mailer, Limits::default(), false)
        .expect("auth")
        .with_roots([ROOT_ID]);
    router(Config {
        s3: None,
        auth: Some(auth),
        default_project: None,
        app_url: None,
        search: None,
        upload: Some(uploads),
        objects,
    })
}

/// The mails sent so far, emptied.
pub fn take(outbox: &Outbox) -> Vec<Mail> {
    std::mem::take(&mut *outbox.lock().expect("outbox"))
}

pub async fn get(app: &Router, path: &str, cookie: Option<&str>) -> (StatusCode, Value) {
    let mut req = Request::builder().uri(path);
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    let res = app
        .clone()
        .oneshot(req.body(Body::empty()).expect("request"))
        .await
        .expect("response");
    let status = res.status();
    let bytes = res.into_body().collect().await.expect("body").to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

pub async fn user(db: &PgPool, email: &str) -> i64 {
    sqlx::query_scalar!(
        "insert into users (email) values ($1::text::citext) returning id",
        email
    )
    .fetch_one(db)
    .await
    .expect("user")
}

/// A user with a given id (legacy ids are kept by the importer).
pub async fn user_with_id(db: &PgPool, id: i64, email: &str) -> i64 {
    sqlx::query_scalar!(
        "insert into users (id, email) values ($1, $2::text::citext) returning id",
        id,
        email
    )
    .fetch_one(db)
    .await
    .expect("user")
}

pub async fn project(db: &PgPool, id: &str, is_public: bool) {
    sqlx::query!(
        "insert into projects (id, is_public, map_boundary_type) values ($1, $2, 'un')",
        id,
        is_public
    )
    .execute(db)
    .await
    .expect("project");
}

pub async fn member(db: &PgPool, project: &str, user: i64, role: &str) {
    sqlx::query!(
        "insert into project_members (project_id, user_id, role) values ($1, $2, $3::text::project_role)",
        project,
        user,
        role
    )
    .execute(db)
    .await
    .expect("member");
}

/// A session cookie for `user`, as the API would set it.
pub async fn session(db: &PgPool, user: i64) -> String {
    let token = secret::new_token().expect("token");
    sqlx::query!(
        "insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '1 hour')",
        secret::token_digest(&token),
        user
    )
        .execute(db)
        .await
        .expect("session");
    format!("mapx_session={token}")
}

/// Optional project attributes for list tests.
#[derive(Default)]
pub struct ProjectSpec<'a> {
    pub title_en: &'a str,
    pub title_fr: Option<&'a str>,
    pub description_en: &'a str,
    pub org_name: Option<&'a str>,
    pub topics: &'a [&'a str],
    pub featured_rank: Option<i32>,
    pub archived: bool,
    pub allow_join: bool,
    pub active: bool,
}

pub async fn project_with(db: &PgPool, id: &str, is_public: bool, spec: ProjectSpec<'_>) {
    let mut title = serde_json::Map::new();
    title.insert("en".into(), spec.title_en.into());
    if let Some(fr) = spec.title_fr {
        title.insert("fr".into(), fr.into());
    }
    let topics: Vec<String> = spec.topics.iter().map(|t| (*t).to_owned()).collect();
    sqlx::query!(
        "insert into projects (id, title, description, is_public, is_active, allow_join, org_name,
                               topics, featured_rank, is_legacy, created_at, map_boundary_type)
         values ($1, $2, jsonb_build_object('en', $3::text), $4, $5, $6, $7, $8, $9, $10, now(), 'un')",
        id,
        Value::Object(title),
        spec.description_en,
        is_public,
        spec.active,
        spec.allow_join,
        spec.org_name,
        &topics,
        spec.featured_rank,
        spec.archived,
    )
    .execute(db)
    .await
    .expect("project");
}

/// A view whose current version belongs to `project`.
pub async fn view_in(db: &PgPool, view: &str, project: &str) {
    sqlx::query!("insert into views (id, type) values ($1, 'vt')", view)
        .execute(db)
        .await
        .expect("view");
    sqlx::query!(
        "insert into view_versions (view_id, type, project_id) values ($1, 'vt', $2)",
        view,
        project
    )
    .execute(db)
    .await
    .expect("view version");
}

/// A request with a method and an optional cookie; status and JSON body.
pub async fn call(
    app: &Router,
    method: &str,
    path: &str,
    cookie: Option<&str>,
) -> (StatusCode, Value) {
    let mut req = Request::builder().method(method).uri(path);
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    let res = app
        .clone()
        .oneshot(req.body(Body::empty()).expect("request"))
        .await
        .expect("response");
    let status = res.status();
    let bytes = res.into_body().collect().await.expect("body").to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

/// A request with a JSON body and an optional cookie; status and JSON body.
pub async fn send(
    app: &Router,
    method: &str,
    path: &str,
    cookie: Option<&str>,
    body: &Value,
) -> (StatusCode, Value) {
    let mut req = Request::builder()
        .method(method)
        .uri(path)
        .header(header::CONTENT_TYPE, "application/json");
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    let res = app
        .clone()
        .oneshot(req.body(Body::from(body.to_string())).expect("request"))
        .await
        .expect("response");
    let status = res.status();
    let bytes = res.into_body().collect().await.expect("body").to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

/// The router with search (a Meilisearch at `search`) and the database.
#[allow(dead_code)]
pub fn app_with_search(db: PgPool, search: mapx_api::search::Search) -> Router {
    let (mailer, _) = Mailer::outbox();
    let auth = Auth::new(db, &[7u8; 32], mailer, Limits::default(), false).expect("auth");
    router(Config {
        auth: Some(auth),
        search: Some(search),
        ..Config::default()
    })
}
