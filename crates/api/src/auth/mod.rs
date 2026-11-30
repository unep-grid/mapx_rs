// SPDX-License-Identifier: GPL-3.0-or-later
//! Login by email code and sessions (docs/auth.md).
//!
//! - `POST /auth/code` `{email, language?}`: mails a single-use code
//!   (`XXX-XXX-XXX-XXX-XXX`, 75 bits), valid
//!   20 minutes (the dictionary text says so). Same answer for known and new
//!   emails: an account is created at its first sign-in. A known account is
//!   mailed at its registered address only.
//! - `POST /auth/session` `{email, code, language?}`: signs in; sets the
//!   session cookie (`HttpOnly`, `SameSite=Lax`; `__Host-` and `Secure` on
//!   HTTPS).
//! - `GET /auth/session`: `{user}`, the signed-in user or null.
//! - `DELETE /auth/session`: signs out.

mod account;
pub mod limit;
pub mod mail;
pub mod secret;
pub mod store;
mod users;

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
use self::store::{Attempt, SignIn, User};

/// Session cookie name on plain HTTP (development).
pub const COOKIE: &str = "mapx_session";
/// Session cookie name on HTTPS: the browser accepts it only from this host,
/// with `Secure`, `Path=/` and no `Domain`, so a sibling host cannot set it.
pub const SECURE_COOKIE: &str = "__Host-mapx_session";
/// Code validity, as stated in the mail text.
pub const CODE_TTL: Duration = Duration::from_secs(20 * 60);
/// Wrong codes allowed before the code is dropped.
pub const MAX_ATTEMPTS: i32 = 5;
/// Session lifetime.
pub const SESSION_TTL: Duration = Duration::from_secs(30 * 24 * 3600);

/// Error building the auth service.
#[derive(Debug)]
pub struct KeyTooShort;

impl std::fmt::Display for KeyTooShort {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "the auth key needs at least {} bytes",
            secret::MIN_KEY_LEN
        )
    }
}

impl std::error::Error for KeyTooShort {}

/// Auth service: database, server key, mailer, rate limits, cookie policy,
/// and the root user ids from the configuration (`MAPX_ROOT_IDS`).
#[derive(Clone)]
pub struct Auth {
    db: PgPool,
    key: Arc<[u8]>,
    mailer: Mailer,
    limits: Arc<Limits>,
    secure_cookie: bool,
    /// Root user ids (docs/auth.md, "Roles").
    roots: Arc<[i64]>,
    creators: Arc<[i64]>,
    developers: Arc<[i64]>,
}

impl std::fmt::Debug for Auth {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Auth")
            .field("mailer", &self.mailer)
            .field("secure_cookie", &self.secure_cookie)
            .field("roots", &self.roots.len())
            .field("creators", &self.creators.len())
            .field("developers", &self.developers.len())
            .finish_non_exhaustive()
    }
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
    /// `key`: the server key for code MACs (at least 32 bytes, kept out of
    /// the database). `secure_cookie`: HTTPS deployment.
    ///
    /// # Errors
    /// [`KeyTooShort`].
    pub fn new(
        db: PgPool,
        key: &[u8],
        mailer: Mailer,
        limits: Limits,
        secure_cookie: bool,
    ) -> Result<Self, KeyTooShort> {
        if key.len() < secret::MIN_KEY_LEN {
            return Err(KeyTooShort);
        }
        Ok(Self {
            db,
            key: key.into(),
            mailer,
            limits: Arc::new(limits),
            secure_cookie,
            roots: Arc::from([]),
            creators: Arc::from([]),
            developers: Arc::from([]),
        })
    }

    /// The root user ids (`MAPX_ROOT_IDS`, see [`parse_root_ids`]). Ids,
    /// not addresses: an id never changes.
    #[must_use]
    pub fn with_roots(mut self, ids: impl IntoIterator<Item = i64>) -> Self {
        self.roots = ids.into_iter().collect();
        self
    }

    /// The project creator ids (`MAPX_PROJECT_CREATOR_IDS`, same forms as
    /// [`parse_root_ids`]); root creates projects too.
    #[must_use]
    pub fn with_creators(mut self, ids: impl IntoIterator<Item = i64>) -> Self {
        self.creators = ids.into_iter().collect();
        self
    }

    /// The developer ids (`MAPX_DEVELOPER_IDS`, same forms): they write custom
    /// code views (legacy developer role). Root is not one by default.
    #[must_use]
    pub fn with_developers(mut self, ids: impl IntoIterator<Item = i64>) -> Self {
        self.developers = ids.into_iter().collect();
        self
    }

    /// `user` with its root and creator flags from the configuration.
    fn with_root_flag(&self, mut user: User) -> User {
        user.is_root = self.roots.contains(&user.id);
        user.is_project_creator = user.is_root || self.creators.contains(&user.id);
        user.is_developer = self.developers.contains(&user.id);
        user
    }

    fn cookie_name(&self) -> &'static str {
        if self.secure_cookie {
            SECURE_COOKIE
        } else {
            COOKIE
        }
    }

    fn cookie(&self, token: &str, max_age: u64) -> HeaderValue {
        let secure = if self.secure_cookie { "; Secure" } else { "" };
        let v = format!(
            "{}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}{secure}",
            self.cookie_name()
        );
        HeaderValue::from_str(&v)
            .unwrap_or_else(|_| HeaderValue::from_static("mapx_session=; Max-Age=0"))
    }

    /// The session token of the request: exactly one cookie of our name.
    /// Several (one planted by another host of the domain) count as none.
    fn token<'h>(&self, headers: &'h HeaderMap) -> Option<&'h str> {
        let name = self.cookie_name();
        let mut found = headers
            .get_all(header::COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|v| v.split(';'))
            .filter_map(|kv| kv.trim().strip_prefix(name)?.strip_prefix('='));
        let first = found.next()?;
        (found.next().is_none() && !first.is_empty()).then_some(first)
    }

    /// The signed-in user of the request, if any (no cookie, or an unknown,
    /// expired or duplicated one, reads as anonymous).
    ///
    /// # Errors
    /// A database error.
    pub async fn user(&self, headers: &HeaderMap) -> sqlx::Result<Option<User>> {
        match self.token(headers) {
            None => Ok(None),
            Some(token) => Ok(store::session_user(&self.db, &secret::token_digest(token))
                .await?
                .map(|u| self.with_root_flag(u))),
        }
    }

    /// The mailer of the service (project mails use it too).
    #[must_use]
    pub fn mailer(&self) -> &Mailer {
        &self.mailer
    }

    /// The database the service reads.
    #[must_use]
    pub fn db(&self) -> &PgPool {
        &self.db
    }
}

/// Root user ids as configured: a JSON-like list (`[1,17,55]`, the Helm
/// value of legacy MapX) or a comma-separated one (`1,17,55`); blank means
/// none.
///
/// # Errors
/// The first entry that is not a positive integer.
pub fn parse_root_ids(value: &str) -> Result<Vec<i64>, String> {
    let inner = value.trim();
    let inner = inner
        .strip_prefix('[')
        .and_then(|v| v.strip_suffix(']'))
        .unwrap_or(inner);
    inner
        .split(',')
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(|v| match v.parse::<i64>() {
            Ok(id) if id > 0 => Ok(id),
            _ => Err(format!("not a user id: {v:?}")),
        })
        .collect()
}

/// Routes under `/auth`; without an auth service every request answers 503.
pub fn routes(auth: Option<Auth>) -> Router {
    Router::new()
        .route("/auth/code", post(request_code))
        .route("/auth/session", get(current).post(sign_in).delete(sign_out))
        .route(
            "/auth/account",
            get(account::show)
                .put(account::update)
                .delete(account::delete),
        )
        .route("/auth/account/email/code", post(account::email_code))
        .route("/auth/account/email", post(account::email_confirm))
        .route("/users", get(users::list))
        .route(
            "/users/{id}/disabled",
            axum::routing::put(users::set_disabled),
        )
        .route("/users/{id}", axum::routing::delete(users::delete))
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

/// A plausible mailbox: what the mail library accepts (no spaces, line
/// breaks or second address), at most 254 bytes.
fn valid_email(email: &str) -> bool {
    email.len() <= 254 && email.parse::<lettre::Address>().is_ok()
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
    let key = email.to_lowercase();
    // A limited address spends none of the total, and the total adds no
    // per-email key when it refuses.
    let limits = &auth.limits;
    if !limit::allow_both(&limits.per_email, &key, &limits.total, "") {
        return error(StatusCode::TOO_MANY_REQUESTS, "too_many_requests");
    }
    let to = match store::account_email(&auth.db, email).await {
        Ok(stored) => stored.unwrap_or_else(|| email.to_owned()),
        Err(e) => return internal(&e),
    };
    let code = match secret::new_code() {
        Ok(c) => c,
        Err(e) => return internal(&e),
    };
    if let Err(e) = store::put_code(
        &auth.db,
        &to,
        &secret::code_digest(&auth.key, &to, &code),
        CODE_TTL.as_secs_f64(),
    )
    .await
    {
        return internal(&e);
    }
    let lang = mail::language(req.language.as_deref());
    if let Err(e) = auth
        .mailer
        .send(mail::code_mail(&to, &secret::display_code(&code), lang))
        .await
    {
        tracing::warn!(error = %e, "auth: code mail not sent");
        return error(StatusCode::BAD_GATEWAY, "mail_failed");
    }
    (StatusCode::ACCEPTED, Json(json!({ "sent": true }))).into_response()
}

#[derive(Debug, Deserialize)]
struct SignInRequest {
    email: String,
    code: String,
    language: Option<String>,
}

async fn sign_in(State(auth): State<Option<Auth>>, Json(req): Json<SignInRequest>) -> Response {
    let Some(auth) = auth else {
        return unavailable();
    };
    let email = req.email.trim();
    if !valid_email(email) {
        return error(StatusCode::BAD_REQUEST, "email_invalid");
    }
    let Some(code) = secret::canonical_code(&req.code) else {
        return error(StatusCode::UNAUTHORIZED, "code_invalid");
    };
    let token = match secret::new_token() {
        Ok(t) => t,
        Err(e) => return internal(&e),
    };
    let attempt = Attempt {
        key: &auth.key,
        email,
        code: &code,
        language: mail::language(req.language.as_deref()),
        max_attempts: MAX_ATTEMPTS,
        token_digest: &secret::token_digest(&token),
        session_ttl_secs: SESSION_TTL.as_secs_f64(),
    };
    let user = match store::sign_in(&auth.db, attempt).await {
        Ok(SignIn::Valid(user)) => user,
        Ok(SignIn::Refused) => return error(StatusCode::UNAUTHORIZED, "code_invalid"),
        Err(e) => return internal(&e),
    };
    let mut res = Json(auth.with_root_flag(user)).into_response();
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
    let user = match auth.user(&headers).await {
        Ok(user) => user,
        Err(e) => return internal(&e),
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
    if let Some(token) = auth.token(&headers)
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
    fn root_ids_read_the_helm_list_or_a_comma_list() {
        assert_eq!(parse_root_ids("[1,17,55]"), Ok(vec![1, 17, 55]));
        assert_eq!(parse_root_ids(" 1, 17 ,55 "), Ok(vec![1, 17, 55]));
        assert_eq!(parse_root_ids("[]"), Ok(vec![]));
        assert_eq!(parse_root_ids(""), Ok(vec![]));
        for bad in ["[1,x]", "admin@mapx.test", "0", "-3", "[1;2]"] {
            assert!(parse_root_ids(bad).is_err(), "{bad}");
        }
    }

    fn auth(secure: bool) -> Auth {
        let db = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy("postgres://localhost/none")
            .expect("lazy pool");
        Auth::new(
            db,
            &[1u8; 32],
            Mailer::outbox().0,
            Limits::default(),
            secure,
        )
        .expect("auth")
    }

    fn cookies(values: &[&'static str]) -> HeaderMap {
        let mut h = HeaderMap::new();
        for v in values {
            h.append(header::COOKIE, HeaderValue::from_static(v));
        }
        h
    }

    #[tokio::test]
    async fn token_is_the_one_cookie_of_our_name() {
        let a = auth(false);
        assert_eq!(
            a.token(&cookies(&[
                "a=1; mapx_session_x=no",
                "b=2; mapx_session=tok; c=3"
            ])),
            Some("tok")
        );
        assert_eq!(a.token(&cookies(&["mapx_session="])), None);
        assert_eq!(
            a.token(&cookies(&["mapx_session=a; mapx_session=b"])),
            None,
            "ambiguous"
        );
        assert_eq!(a.token(&cookies(&["__Host-mapx_session=tok"])), None);
    }

    #[tokio::test]
    async fn https_uses_a_host_only_secure_cookie() {
        let a = auth(true);
        assert_eq!(
            a.token(&cookies(&["mapx_session=x; __Host-mapx_session=tok"])),
            Some("tok")
        );
        let set = a.cookie("tok", 60);
        let set = set.to_str().expect("ascii");
        assert!(
            set.starts_with("__Host-mapx_session=tok; Path=/;") && set.ends_with("; Secure"),
            "{set}"
        );
        assert!(!set.contains("Domain"));
    }

    #[tokio::test]
    async fn short_keys_are_refused() {
        let db = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy("postgres://localhost/none")
            .expect("lazy pool");
        assert!(Auth::new(db, &[1u8; 31], Mailer::outbox().0, Limits::default(), false).is_err());
    }

    #[test]
    fn email_shape() {
        assert!(valid_email("a.b@unepgrid.ch"));
        let long = format!("{}@x.org", "a".repeat(250));
        for e in [
            "",
            "a",
            "a@",
            "@b",
            "a b@c.d",
            "a@b@c",
            "a@x.org\r\nBcc: b@y.org",
            "a@x.org, b@y.org",
            &long,
        ] {
            assert!(!valid_email(e), "{e:?}");
        }
    }
}
