// SPDX-License-Identifier: GPL-3.0-or-later
//! Login by email code and sessions (docs/auth.md).
//!
//! - `POST /auth/code` `{email, language?}`: mails a 6-digit code, valid
//!   20 minutes (the dictionary text says so). Same answer for known and new
//!   emails: an account is created at its first sign-in.
//! - `POST /auth/session` `{email, code, language?}`: signs in; sets the
//!   `mapx_session` cookie (`HttpOnly`, `SameSite=Lax`).
//! - `GET /auth/session`: `{user}`, the signed-in user or null.
//! - `DELETE /auth/session`: signs out.

pub mod limit;
pub mod mail;
pub mod secret;
pub mod store;

use std::sync::Arc;
use std::time::Duration;

use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use sqlx::PgPool;

use self::limit::Limiter;
use self::mail::Mailer;
use self::store::Check;

/// Session cookie name.
pub const COOKIE: &str = "mapx_session";
/// Code validity, as stated in the mail text.
pub const CODE_TTL: Duration = Duration::from_secs(20 * 60);
/// Wrong codes allowed before the code is dropped.
pub const MAX_ATTEMPTS: i32 = 5;
/// Session lifetime.
pub const SESSION_TTL: Duration = Duration::from_secs(30 * 24 * 3600);

/// Auth service: database, mailer, rate limits, cookie policy.
#[derive(Debug, Clone)]
pub struct Auth {
    db: PgPool,
    mailer: Mailer,
    limits: Arc<Limits>,
    secure_cookie: bool,
}

/// Code requests per email and in total (mail volume).
#[derive(Debug)]
pub struct Limits {
    pub per_email: Limiter,
    pub total: Limiter,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            per_email: Limiter::new(3, Duration::from_secs(10 * 60)),
            total: Limiter::new(100, Duration::from_secs(10 * 60)),
        }
    }
}

impl Auth {
    /// `secure_cookie` adds `Secure` to the cookie (HTTPS deployments).
    #[must_use]
    pub fn new(db: PgPool, mailer: Mailer, limits: Limits, secure_cookie: bool) -> Self {
        Self {
            db,
            mailer,
            limits: Arc::new(limits),
            secure_cookie,
        }
    }

    fn cookie(&self, token: &str, max_age: u64) -> HeaderValue {
        let secure = if self.secure_cookie { "; Secure" } else { "" };
        let v =
            format!("{COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}{secure}");
        HeaderValue::from_str(&v)
            .unwrap_or_else(|_| HeaderValue::from_static("mapx_session=; Max-Age=0"))
    }
}

/// Routes under `/auth`; without an auth service every request answers 503.
pub fn routes(auth: Option<Auth>) -> Router {
    Router::new()
        .route("/auth/code", post(request_code))
        .route("/auth/session", get(current).post(sign_in).delete(sign_out))
        .with_state(auth)
}

fn error(status: StatusCode, code: &str) -> Response {
    (status, Json(json!({ "error": code }))).into_response()
}

fn unavailable() -> Response {
    error(StatusCode::SERVICE_UNAVAILABLE, "unavailable")
}

fn internal(e: &dyn std::fmt::Display) -> Response {
    tracing::error!(error = %e, "auth");
    error(StatusCode::INTERNAL_SERVER_ERROR, "internal")
}

/// A plausible mailbox: what the mail library accepts, at most 254 bytes.
fn valid_email(email: &str) -> bool {
    email.len() <= 254 && email.parse::<lettre::Address>().is_ok()
}

/// The session token of the request cookie, if any.
fn token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .find_map(|kv| kv.trim().strip_prefix(COOKIE)?.strip_prefix('='))
        .filter(|t| !t.is_empty())
}

#[derive(Debug, Deserialize)]
struct CodeRequest {
    email: String,
    language: Option<String>,
}

async fn request_code(State(auth): State<Option<Auth>>, Json(req): Json<CodeRequest>) -> Response {
    let Some(auth) = auth else {
        return unavailable();
    };
    let email = req.email.trim();
    if !valid_email(email) {
        return error(StatusCode::BAD_REQUEST, "email_invalid");
    }
    if !auth.limits.per_email.allow(&email.to_lowercase()) || !auth.limits.total.allow("") {
        return error(StatusCode::TOO_MANY_REQUESTS, "too_many_requests");
    }
    let code = match secret::new_code() {
        Ok(c) => c,
        Err(e) => return internal(&e),
    };
    if let Err(e) = store::put_code(
        &auth.db,
        email,
        &secret::code_digest(email, &code),
        CODE_TTL.as_secs_f64(),
    )
    .await
    {
        return internal(&e);
    }
    let lang = mail::language(req.language.as_deref());
    if let Err(e) = auth.mailer.send(mail::code_mail(email, &code, lang)).await {
        tracing::warn!(error = %e, "auth: code mail not sent");
        return error(StatusCode::BAD_GATEWAY, "mail_failed");
    }
    (StatusCode::ACCEPTED, Json(json!({ "sent": true }))).into_response()
}

#[derive(Debug, Deserialize)]
struct SignIn {
    email: String,
    code: String,
    language: Option<String>,
}

async fn sign_in(State(auth): State<Option<Auth>>, Json(req): Json<SignIn>) -> Response {
    let Some(auth) = auth else {
        return unavailable();
    };
    let email = req.email.trim();
    let code = req.code.trim();
    if !valid_email(email) {
        return error(StatusCode::BAD_REQUEST, "email_invalid");
    }
    if !secret::is_code(code) {
        return error(StatusCode::UNAUTHORIZED, "code_invalid");
    }
    let lang = mail::language(req.language.as_deref());
    let user = match store::check_code(
        &auth.db,
        email,
        &secret::code_digest(email, code),
        lang,
        MAX_ATTEMPTS,
    )
    .await
    {
        Ok(Check::Valid(user)) => user,
        Ok(Check::Missing) => return error(StatusCode::UNAUTHORIZED, "code_expired"),
        Ok(Check::Wrong { locked: false }) => {
            return error(StatusCode::UNAUTHORIZED, "code_invalid");
        }
        Ok(Check::Wrong { locked: true }) => {
            return error(StatusCode::TOO_MANY_REQUESTS, "code_locked");
        }
        Err(e) => return internal(&e),
    };
    let token = match secret::new_token() {
        Ok(t) => t,
        Err(e) => return internal(&e),
    };
    if let Err(e) = store::open_session(
        &auth.db,
        &secret::token_digest(&token),
        user.id,
        SESSION_TTL.as_secs_f64(),
    )
    .await
    {
        return internal(&e);
    }
    let mut res = Json(user).into_response();
    res.headers_mut().insert(
        header::SET_COOKIE,
        auth.cookie(&token, SESSION_TTL.as_secs()),
    );
    res.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

/// Being signed out is a normal state, not an error: `{"user": null}`.
async fn current(State(auth): State<Option<Auth>>, headers: HeaderMap) -> Response {
    let Some(auth) = auth else {
        return unavailable();
    };
    let user = match token(&headers) {
        None => None,
        Some(token) => match store::session_user(&auth.db, &secret::token_digest(token)).await {
            Ok(user) => user,
            Err(e) => return internal(&e),
        },
    };
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "user": user })),
    )
        .into_response()
}

async fn sign_out(State(auth): State<Option<Auth>>, headers: HeaderMap) -> Response {
    let Some(auth) = auth else {
        return unavailable();
    };
    if let Some(token) = token(&headers)
        && let Err(e) = store::close_session(&auth.db, &secret::token_digest(token)).await
    {
        return internal(&e);
    }
    let mut res = StatusCode::NO_CONTENT.into_response();
    res.headers_mut()
        .insert(header::SET_COOKIE, auth.cookie("", 0));
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_is_read_from_any_cookie_header() {
        let mut h = HeaderMap::new();
        h.append(
            header::COOKIE,
            HeaderValue::from_static("a=1; mapx_session_x=no"),
        );
        h.append(
            header::COOKIE,
            HeaderValue::from_static("b=2; mapx_session=tok; c=3"),
        );
        assert_eq!(token(&h), Some("tok"));
        let mut h = HeaderMap::new();
        h.append(header::COOKIE, HeaderValue::from_static("mapx_session="));
        assert_eq!(token(&h), None);
    }

    #[test]
    fn email_shape() {
        assert!(valid_email("a.b@unepgrid.ch"));
        for e in [
            "",
            "a",
            "a@",
            "@b",
            "a b@c.d",
            "a@b@c",
            &format!("{}@x.org", "a".repeat(250)),
        ] {
            assert!(!valid_email(e), "{e}");
        }
    }
}
