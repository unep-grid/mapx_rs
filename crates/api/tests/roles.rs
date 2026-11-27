// SPDX-License-Identifier: GPL-3.0-or-later
//! Roles and authorization (docs/auth.md, "Roles"), against a fresh migrated
//! database per test. Sessions are opened directly in the database (the login
//! flow has its own tests in auth.rs). Root comes from the configuration
//! (`MAPX_ROOT_IDS`): here the user id `ROOT_ID`.

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use http_body_util::BodyExt;
use mapx_api::auth::mail::Mailer;
use mapx_api::auth::{Auth, Limits, secret};
use mapx_api::{Config, router};
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

/// Id of the root user of `world`.
const ROOT_ID: i64 = 42;

fn app(db: PgPool) -> Router {
    app_with_roots(db, &[ROOT_ID])
}

fn app_with_roots(db: PgPool, roots: &[i64]) -> Router {
    let (mailer, _) = Mailer::outbox();
    let auth = Auth::new(db, &[7u8; 32], mailer, Limits::default(), false)
        .expect("auth")
        .with_roots(roots.iter().copied());
    router(Config {
        s3: None,
        auth: Some(auth),
    })
}

async fn get(app: &Router, path: &str, cookie: Option<&str>) -> (StatusCode, Value) {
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

async fn user(db: &PgPool, email: &str) -> i64 {
    sqlx::query_scalar!(
        "insert into users (email) values ($1::text::citext) returning id",
        email
    )
    .fetch_one(db)
    .await
    .expect("user")
}

/// A user with a given id (legacy ids are kept by the importer).
async fn user_with_id(db: &PgPool, id: i64, email: &str) -> i64 {
    sqlx::query_scalar!(
        "insert into users (id, email) values ($1, $2::text::citext) returning id",
        id,
        email
    )
    .fetch_one(db)
    .await
    .expect("user")
}

async fn project(db: &PgPool, id: &str, is_public: bool) {
    sqlx::query!(
        "insert into projects (id, is_public, map_boundary_type) values ($1, $2, 'un')",
        id,
        is_public
    )
    .execute(db)
    .await
    .expect("project");
}

async fn member(db: &PgPool, project: &str, user: i64, role: &str) {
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
async fn session(db: &PgPool, user: i64) -> String {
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

struct World {
    root: String,
    admin: String,
    publisher: String,
    member: String,
    outsider: String,
}

/// P: private, with an admin, a publisher and a member. Q: public, no member.
async fn world(db: &PgPool) -> World {
    project(db, "P", false).await;
    project(db, "Q", true).await;
    let root = user_with_id(db, ROOT_ID, "root@mapx.test").await;
    let admin = user(db, "admin@mapx.test").await;
    let publisher = user(db, "publisher@mapx.test").await;
    let member_id = user(db, "member@mapx.test").await;
    let outsider = user(db, "visitor@mapx.test").await;
    member(db, "P", admin, "admin").await;
    member(db, "P", publisher, "publisher").await;
    member(db, "P", member_id, "member").await;
    World {
        root: session(db, root).await,
        admin: session(db, admin).await,
        publisher: session(db, publisher).await,
        member: session(db, member_id).await,
        outsider: session(db, outsider).await,
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn members_get_their_role_and_root_is_admin_everywhere(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    for (cookie, role, root) in [
        (&w.admin, "admin", false),
        (&w.publisher, "publisher", false),
        (&w.member, "member", false),
        (&w.root, "admin", true),
    ] {
        let (status, body) = get(&app, "/projects/P/role", Some(cookie)).await;
        assert_eq!(status, StatusCode::OK, "{role}");
        assert_eq!(body, json!({ "project": "P", "role": role, "root": root }));
    }
    let (_, body) = get(&app, "/projects/Q/role", Some(&w.root)).await;
    assert_eq!(
        body["role"], "admin",
        "root on a project it is not a member of"
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_public_project_has_guests_a_private_one_does_not_exist_for_outsiders(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    for cookie in [None, Some(w.outsider.as_str())] {
        let (status, body) = get(&app, "/projects/Q/role", cookie).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["role"], "guest");
        assert_eq!(body["root"], false);
        // Private: the same answer as a project that does not exist.
        for path in ["/projects/P/role", "/projects/NOPE/role"] {
            let (status, body) = get(&app, path, cookie).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "{path}");
            assert_eq!(body, json!({ "error": "not_found" }));
        }
    }
    // A member of P is an outsider of nothing else: Q stays guest for them.
    let (_, body) = get(&app, "/projects/Q/role", Some(&w.member)).await;
    assert_eq!(body["role"], "guest");
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_inactive_project_is_visible_to_root_only(db: PgPool) {
    let w = world(&db).await;
    sqlx::query!("update projects set is_active = false where id = 'P'")
        .execute(&db)
        .await
        .expect("deactivate");
    let app = app(db);
    for cookie in [&w.admin, &w.member] {
        assert_eq!(
            get(&app, "/projects/P/role", Some(cookie)).await.0,
            StatusCode::NOT_FOUND
        );
    }
    assert_eq!(
        get(&app, "/projects/P/role", Some(&w.root)).await.0,
        StatusCode::OK
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_session_says_whether_the_user_is_root(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let (_, body) = get(&app, "/auth/session", Some(&w.root)).await;
    assert_eq!(body["user"]["isRoot"], true);
    let (_, body) = get(&app, "/auth/session", Some(&w.admin)).await;
    assert_eq!(body["user"]["isRoot"], false);
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_expired_or_forged_session_reads_as_anonymous(db: PgPool) {
    let w = world(&db).await;
    sqlx::query!("update sessions set expires_at = now() - interval '1 second'")
        .execute(&db)
        .await
        .expect("expire");
    let app = app(db);
    assert_eq!(
        get(&app, "/projects/P/role", Some(&w.admin)).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        get(&app, "/projects/Q/role", Some("mapx_session=forged"))
            .await
            .1["role"],
        "guest"
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn role_answers_are_never_cached_refusals_included(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    for (path, cookie) in [
        ("/projects/P/role", Some(w.admin.as_str())),
        ("/projects/P/role", None),
        ("/projects/NOPE/role", None),
        ("/projects/Q/role", None),
    ] {
        let mut req = Request::builder().uri(path);
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        let res = app
            .clone()
            .oneshot(req.body(Body::empty()).expect("request"))
            .await
            .expect("response");
        assert_eq!(
            res.headers()[header::CACHE_CONTROL],
            "no-store",
            "{path} {}",
            res.status()
        );
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_dev_seed_reruns_without_touching_other_members(db: PgPool) {
    // The seed file as is (plain SQL), twice, with a member from outside the
    // dev accounts, who must survive.
    let seed = include_str!("../../../docker/db/dev/seed.sql");
    sqlx::raw_sql(seed).execute(&db).await.expect("seed once");
    let other = user(&db, "someone@example.org").await;
    member(&db, "MX-DEV-PRIVATE", other, "member").await;
    sqlx::raw_sql(seed).execute(&db).await.expect("seed again");
    let rows = sqlx::query_scalar!(
        "select count(*) from project_members where project_id like 'MX-DEV-%'"
    )
    .fetch_one(&db)
    .await
    .expect("count");
    assert_eq!(
        rows,
        Some(5),
        "publisher and member in both projects, and the other member"
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn removing_a_root_from_the_configuration_takes_effect_on_open_sessions(db: PgPool) {
    let w = world(&db).await;
    let before = app(db.clone());
    assert_eq!(
        get(&before, "/projects/P/role", Some(&w.root)).await.1["role"],
        "admin"
    );
    // The API restarted without that id in MAPX_ROOT_IDS: same session.
    let after = app_with_roots(db, &[]);
    assert_eq!(
        get(&after, "/projects/P/role", Some(&w.root)).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        get(&after, "/auth/session", Some(&w.root)).await.1["user"]["isRoot"],
        false
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn root_follows_the_user_id_not_the_address(db: PgPool) {
    let w = world(&db).await;
    sqlx::query!(
        "update users set email = 'renamed@mapx.test' where id = $1",
        ROOT_ID
    )
    .execute(&db)
    .await
    .expect("rename");
    // Another account under the old address is not root.
    let other = user(&db, "root@mapx.test").await;
    let other = session(&db, other).await;
    let app = app(db);
    assert_eq!(
        get(&app, "/projects/P/role", Some(&w.root)).await.1["role"],
        "admin"
    );
    assert_eq!(
        get(&app, "/auth/session", Some(&w.root)).await.1["user"]["isRoot"],
        true
    );
    assert_eq!(
        get(&app, "/projects/P/role", Some(&other)).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        get(&app, "/auth/session", Some(&other)).await.1["user"]["isRoot"],
        false
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_dev_seed_never_renames_an_account_holding_one_of_its_ids(db: PgPool) {
    user_with_id(&db, 910_002, "someone@example.org").await;
    let seed = include_str!("../../../docker/db/dev/seed.sql");
    let err = sqlx::raw_sql(seed).execute(&db).await.expect_err("refused");
    assert!(err.to_string().contains("another address"), "{err}");
    let email = sqlx::query_scalar!("select email::text from users where id = 910002")
        .fetch_one(&db)
        .await
        .expect("kept");
    assert_eq!(email.as_deref(), Some("someone@example.org"));
}
