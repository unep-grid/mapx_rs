// SPDX-License-Identifier: GPL-3.0-or-later
//! Login by email code and sessions, against a fresh migrated database per
//! test (`sqlx::test`; `DATABASE_URL` names the server, see docs/auth.md).

use std::sync::{Arc, Mutex};

use axum::Router;
use axum::body::Body;
use axum::http::{HeaderMap, Request, StatusCode, header};
use http_body_util::BodyExt;
use mapx_api::auth::limit::Limiter;
use mapx_api::auth::mail::{Mail, Mailer};
use mapx_api::auth::{Auth, Limits};
use mapx_api::{Config, router};
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

struct App {
    router: Router,
    outbox: Arc<Mutex<Vec<Mail>>>,
}

fn app(db: PgPool) -> App {
    app_with(db, Limits::default())
}

fn app_with(db: PgPool, limits: Limits) -> App {
    let (mailer, outbox) = Mailer::outbox();
    let auth = Auth::new(db, &[7u8; 32], mailer, limits, false).expect("auth");
    App {
        router: router(Config {
            s3: None,
            auth: Some(auth),
            default_project: None,
            app_url: None,
            search: None,
            upload: None,
            objects: None,
        }),
        outbox,
    }
}

struct Reply {
    status: StatusCode,
    headers: HeaderMap,
    json: Value,
}

impl App {
    async fn call(
        &self,
        method: &str,
        path: &str,
        body: Option<Value>,
        cookie: Option<&str>,
    ) -> Reply {
        let mut req = Request::builder().method(method).uri(path);
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        let body = match body {
            Some(b) => {
                req = req.header(header::CONTENT_TYPE, "application/json");
                Body::from(b.to_string())
            }
            None => Body::empty(),
        };
        let res = self
            .router
            .clone()
            .oneshot(req.body(body).expect("request"))
            .await
            .expect("response");
        let (parts, body) = res.into_parts();
        let bytes = body.collect().await.expect("body").to_bytes();
        let json = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        Reply {
            status: parts.status,
            headers: parts.headers,
            json,
        }
    }

    async fn request_code(&self, email: &str, language: &str) -> Reply {
        self.call(
            "POST",
            "/auth/code",
            Some(json!({ "email": email, "language": language })),
            None,
        )
        .await
    }

    async fn sign_in(&self, email: &str, code: &str) -> Reply {
        self.call(
            "POST",
            "/auth/session",
            Some(json!({ "email": email, "code": code })),
            None,
        )
        .await
    }

    /// The code of the last mail sent to `email`.
    fn code_for(&self, email: &str) -> String {
        let sent = self.outbox.lock().expect("lock");
        let mail = sent
            .iter()
            .rev()
            .find(|m| m.to == email)
            .expect("a mail for this address");
        mail.text
            .split_whitespace()
            .find(|w| {
                w.len() == 19 && w.split('-').count() == 5 && w.split('-').all(|g| g.len() == 3)
            })
            .expect("an XXX-XXX-XXX-XXX-XXX code in the mail")
            .to_owned()
    }

    /// `GET /auth/session`: always 200; the signed-in user or null.
    async fn current(&self, cookie: Option<&str>) -> Value {
        let r = self.call("GET", "/auth/session", None, cookie).await;
        assert_eq!(r.status, StatusCode::OK);
        assert_eq!(r.headers[header::CACHE_CONTROL], "no-store");
        r.json["user"].clone()
    }

    fn mails(&self) -> usize {
        self.outbox.lock().expect("lock").len()
    }
}

/// `mapx_session=<token>` from a Set-Cookie header.
fn session_cookie(headers: &HeaderMap) -> String {
    let set = headers[header::SET_COOKIE].to_str().expect("ascii");
    set.split(';').next().expect("pair").to_owned()
}

/// A code that is not the right one.
fn other(code: &str) -> String {
    let last = if code.ends_with('0') { "1" } else { "0" };
    format!("{}{last}", &code[..code.len() - 1])
}

#[sqlx::test(migrations = "../../migrations")]
async fn code_mail_sign_in_me_and_sign_out(db: PgPool) {
    let app = app(db.clone());
    let r = app.request_code("Ada@Example.org", "fr").await;
    assert_eq!(r.status, StatusCode::ACCEPTED);
    let mail = app.outbox.lock().expect("lock")[0].clone();
    assert_eq!(mail.to, "Ada@Example.org");
    assert_eq!(
        mail.subject, "Demande de mot de passe à usage unique",
        "French dictionary text"
    );
    let code = app.code_for("Ada@Example.org");

    let stored: Vec<u8> = sqlx::query_scalar("select code_hash from auth_codes")
        .fetch_one(&db)
        .await
        .expect("row");
    assert_eq!(stored.len(), 32);
    assert!(
        !stored.windows(6).any(|w| w == code.as_bytes()),
        "only the digest is stored"
    );

    let r = app.sign_in("ada@example.org", &code).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.json);
    assert_eq!(
        r.json["email"], "Ada@Example.org",
        "a new account takes the address the code was mailed to"
    );
    let set = r.headers[header::SET_COOKIE]
        .to_str()
        .expect("ascii")
        .to_owned();
    for part in ["HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=2592000"] {
        assert!(set.contains(part), "{set}");
    }
    assert!(!set.contains("Secure"), "plain HTTP stack");
    let cookie = session_cookie(&r.headers);

    let (validated, language): (bool, Option<String>) =
        sqlx::query_as("select is_validated, language from users where email = 'ada@example.org'")
            .fetch_one(&db)
            .await
            .expect("user created");
    assert!(validated);
    assert_eq!(language.as_deref(), Some("en"), "sign-in language");

    assert_eq!(app.current(Some(&cookie)).await["email"], "Ada@Example.org");

    let out = app
        .call("DELETE", "/auth/session", None, Some(&cookie))
        .await;
    assert_eq!(out.status, StatusCode::NO_CONTENT);
    assert!(
        out.headers[header::SET_COOKIE]
            .to_str()
            .expect("ascii")
            .contains("Max-Age=0")
    );
    assert_eq!(app.current(Some(&cookie)).await, Value::Null);
    let left: i64 = sqlx::query_scalar("select count(*) from sessions")
        .fetch_one(&db)
        .await
        .expect("count");
    assert_eq!(left, 0);
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_code_works_once(db: PgPool) {
    let app = app(db);
    app.request_code("a@x.org", "en").await;
    let code = app.code_for("a@x.org");
    assert_eq!(app.sign_in("a@x.org", &code).await.status, StatusCode::OK);
    let again = app.sign_in("a@x.org", &code).await;
    assert_eq!(
        (again.status, again.json["error"].as_str()),
        (StatusCode::UNAUTHORIZED, Some("code_invalid"))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_code_may_be_typed_without_dashes_in_lower_case(db: PgPool) {
    let app = app(db);
    app.request_code("a@x.org", "en").await;
    let typed = app.code_for("a@x.org").replace('-', " ").to_lowercase();
    assert_eq!(app.sign_in("a@x.org", &typed).await.status, StatusCode::OK);
}

#[sqlx::test(migrations = "../../migrations")]
async fn wrong_codes_lock_the_code_after_five_attempts(db: PgPool) {
    let app = app(db);
    app.request_code("a@x.org", "en").await;
    let code = app.code_for("a@x.org");
    let wrong = other(&code);
    for _ in 0..4 {
        let r = app.sign_in("a@x.org", &wrong).await;
        assert_eq!(
            (r.status, r.json["error"].as_str()),
            (StatusCode::UNAUTHORIZED, Some("code_invalid"))
        );
    }
    let r = app.sign_in("a@x.org", &wrong).await;
    assert_eq!(
        (r.status, r.json["error"].as_str()),
        (StatusCode::UNAUTHORIZED, Some("code_invalid")),
        "the fifth wrong code reads like any refusal"
    );
    let r = app.sign_in("a@x.org", &code).await;
    assert_eq!(
        r.json["error"], "code_invalid",
        "the right code is gone too"
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn malformed_codes_do_not_use_attempts(db: PgPool) {
    let app = app(db.clone());
    app.request_code("a@x.org", "en").await;
    for bad in [
        "",
        "12345",
        "GBB-28E-KZ4-C18-KH",
        "GBB-28E-KZ4-CU8-KH0",
        "GBB-28E-KZ4-C18-KH00",
    ] {
        assert_eq!(
            app.sign_in("a@x.org", bad).await.json["error"],
            "code_invalid"
        );
    }
    let attempts: i32 = sqlx::query_scalar("select attempts from auth_codes")
        .fetch_one(&db)
        .await
        .expect("row");
    assert_eq!(attempts, 0);
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_new_code_replaces_the_pending_one(db: PgPool) {
    let app = app(db);
    app.request_code("a@x.org", "en").await;
    let first = app.code_for("a@x.org");
    app.request_code("a@x.org", "en").await;
    let second = app.code_for("a@x.org");
    if first != second {
        assert_eq!(
            app.sign_in("a@x.org", &first).await.status,
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(app.sign_in("a@x.org", &second).await.status, StatusCode::OK);
}

#[sqlx::test(migrations = "../../migrations")]
async fn expired_codes_and_sessions_are_refused(db: PgPool) {
    let app = app(db.clone());
    app.request_code("a@x.org", "en").await;
    let code = app.code_for("a@x.org");
    sqlx::query("update auth_codes set expires_at = now() - interval '1 second'")
        .execute(&db)
        .await
        .expect("expire");
    assert_eq!(
        app.sign_in("a@x.org", &code).await.json["error"],
        "code_invalid"
    );

    app.request_code("a@x.org", "en").await;
    let r = app.sign_in("a@x.org", &app.code_for("a@x.org")).await;
    let cookie = session_cookie(&r.headers);
    sqlx::query("update sessions set expires_at = now() - interval '1 second'")
        .execute(&db)
        .await
        .expect("expire");
    assert_eq!(app.current(Some(&cookie)).await, Value::Null);
}

#[sqlx::test(migrations = "../../migrations")]
async fn code_requests_are_limited_per_email_whatever_the_case(db: PgPool) {
    let app = app(db);
    for e in ["a@x.org", "A@x.org", "a@X.ORG"] {
        assert_eq!(app.request_code(e, "en").await.status, StatusCode::ACCEPTED);
    }
    let r = app.request_code("a@x.org", "en").await;
    assert_eq!(
        (r.status, r.json["error"].as_str()),
        (StatusCode::TOO_MANY_REQUESTS, Some("too_many_requests"))
    );
    assert_eq!(app.mails(), 3);
    assert_eq!(
        app.request_code("b@x.org", "en").await.status,
        StatusCode::ACCEPTED
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn invalid_emails_get_no_mail(db: PgPool) {
    let app = app(db);
    for e in ["", "nobody", "a@", "a b@x.org"] {
        let r = app.request_code(e, "en").await;
        assert_eq!(
            (r.status, r.json["error"].as_str()),
            (StatusCode::BAD_REQUEST, Some("email_invalid")),
            "{e:?}"
        );
    }
    assert_eq!(app.mails(), 0);
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_existing_account_keeps_its_id_and_language(db: PgPool) {
    let id: i64 = sqlx::query_scalar(
        "insert into users (email, language) values ('old@x.org', 'ar') returning id",
    )
    .fetch_one(&db)
    .await
    .expect("user");
    let app = app(db);
    app.request_code("OLD@x.org", "fr").await;
    assert!(
        app.outbox
            .lock()
            .expect("lock")
            .iter()
            .all(|m| m.to == "old@x.org"),
        "a known account is mailed at its registered address only"
    );
    let r = app.sign_in("OLD@x.org", &app.code_for("old@x.org")).await;
    assert_eq!(r.json["id"], id);
    assert_eq!(r.json["email"], "old@x.org");
    assert_eq!(r.json["language"], "ar");
}

#[sqlx::test(migrations = "../../migrations")]
async fn no_or_forged_cookie_reads_as_signed_out(db: PgPool) {
    let app = app(db);
    assert_eq!(app.current(None).await, Value::Null);
    let forged = Some("mapx_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    assert_eq!(app.current(forged).await, Value::Null);
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_code_signs_in_once_under_concurrent_submissions(db: PgPool) {
    let app = app(db.clone());
    app.request_code("a@x.org", "en").await;
    let code = app.code_for("a@x.org");
    let (a, b) = tokio::join!(app.sign_in("a@x.org", &code), app.sign_in("a@x.org", &code));
    let ok = [a.status, b.status]
        .iter()
        .filter(|s| **s == StatusCode::OK)
        .count();
    assert_eq!(ok, 1, "{} {}", a.status, b.status);
    let sessions: i64 = sqlx::query_scalar("select count(*) from sessions")
        .fetch_one(&db)
        .await
        .expect("count");
    assert_eq!(sessions, 1);
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_account_created_meanwhile_under_another_spelling_is_not_signed_in(db: PgPool) {
    let app = app(db.clone());
    app.request_code("a@x.org", "en").await;
    let code = app.code_for("a@x.org");
    sqlx::query("insert into users (email) values ('A@x.org')")
        .execute(&db)
        .await
        .expect("user");
    let r = app.sign_in("a@x.org", &code).await;
    assert_eq!(
        (r.status, r.json["error"].as_str()),
        (StatusCode::UNAUTHORIZED, Some("code_invalid"))
    );
    let sessions: i64 = sqlx::query_scalar("select count(*) from sessions")
        .fetch_one(&db)
        .await
        .expect("count");
    assert_eq!(sessions, 0);
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_limited_address_spends_none_of_the_total(db: PgPool) {
    let per = std::time::Duration::from_secs(600);
    let app = app_with(
        db,
        Limits {
            per_email: Limiter::new(1, per),
            total: Limiter::new(2, per),
        },
    );
    assert_eq!(
        app.request_code("a@x.org", "en").await.status,
        StatusCode::ACCEPTED
    );
    for _ in 0..5 {
        assert_eq!(
            app.request_code("a@x.org", "en").await.status,
            StatusCode::TOO_MANY_REQUESTS
        );
    }
    assert_eq!(
        app.request_code("b@x.org", "en").await.status,
        StatusCode::ACCEPTED,
        "b still has room"
    );
    assert_eq!(
        app.request_code("c@x.org", "en").await.status,
        StatusCode::TOO_MANY_REQUESTS,
        "total used up"
    );
}

#[tokio::test]
async fn unconfigured_auth_answers_503() {
    let r = router(Config::default())
        .oneshot(
            Request::get("/auth/session")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(r.status(), StatusCode::SERVICE_UNAVAILABLE);
}
