// SPDX-License-Identifier: GPL-3.0-or-later
//! The account of the signed-in user (docs/auth.md, "Account"): its profile
//! and memberships, its interface language, an e-mail change proven by a
//! code mailed to the new address (kept apart from the sign-in codes: it
//! never opens a session nor creates an account), and the deletion of the
//! account, the address typed again. Root (from the configuration) is never
//! deleted here, nor the last admin of an active project; what refers to the
//! account follows the schema (memberships and sessions go, authorship is
//! set to none).

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::{Value, json};

use super::store::User;
use super::{
    Auth, CODE_TTL, MAX_ATTEMPTS, error, internal, limit, mail, secret, unavailable, valid_email,
};

/// The signed-in user, or the answer for none.
async fn signed_in(auth: Option<&Auth>, headers: &HeaderMap) -> Result<(Auth, User), Response> {
    let Some(auth) = auth else {
        return Err(unavailable());
    };
    match auth.user(headers).await {
        Ok(Some(u)) => Ok((auth.clone(), u)),
        Ok(None) => Err(error(StatusCode::UNAUTHORIZED, "sign_in_required")),
        Err(e) => Err(internal(&e)),
    }
}

fn private(res: Response) -> Response {
    let mut res = res;
    res.headers_mut().insert(
        header::CACHE_CONTROL,
        axum::http::HeaderValue::from_static("no-store"),
    );
    res
}

/// `GET /auth/account`: `{user, memberships: [{projectId, title, role}]}`
/// (active projects, by id).
pub(super) async fn show(State(auth): State<Option<Auth>>, headers: HeaderMap) -> Response {
    let (auth, user) = match signed_in(auth.as_ref(), &headers).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let rows = sqlx::query!(
        r#"select p.id, p.title, m.role::text as "role!"
           from project_members m join projects p on p.id = m.project_id
           where m.user_id = $1 and p.is_active order by p.id"#,
        user.id
    )
    .fetch_all(&auth.db)
    .await;
    match rows {
        Ok(rows) => {
            let memberships: Vec<Value> = rows
                .into_iter()
                .map(|r| json!({ "projectId": r.id, "title": r.title, "role": r.role }))
                .collect();
            private(Json(json!({ "user": user, "memberships": memberships })).into_response())
        }
        Err(e) => internal(&e),
    }
}

#[derive(Deserialize)]
pub(super) struct Update {
    language: Option<String>,
}

/// `PUT /auth/account` `{language}`: the interface language (one of the ten,
/// or null), used for its mails; 422 `bad_language`.
pub(super) async fn update(
    State(auth): State<Option<Auth>>,
    headers: HeaderMap,
    Json(body): Json<Update>,
) -> Response {
    let (auth, user) = match signed_in(auth.as_ref(), &headers).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    if body
        .language
        .as_deref()
        .is_some_and(|l| !mail::LANGUAGES.contains(&l))
    {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "bad_language");
    }
    match sqlx::query!(
        "update users set language = $2 where id = $1",
        user.id,
        body.language
    )
    .execute(&auth.db)
    .await
    {
        Ok(_) => private(Json(json!({ "language": body.language })).into_response()),
        Err(e) => internal(&e),
    }
}

#[derive(Deserialize)]
pub(super) struct EmailCode {
    email: String,
}

/// `POST /auth/account/email/code` `{email}`: 202, a code mailed to the new
/// address; 400 `email_invalid`, 409 `same_email` / `email_taken`, 429.
pub(super) async fn email_code(
    State(auth): State<Option<Auth>>,
    headers: HeaderMap,
    Json(body): Json<EmailCode>,
) -> Response {
    let (auth, user) = match signed_in(auth.as_ref(), &headers).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let email = body.email.trim();
    if !valid_email(email) {
        return error(StatusCode::BAD_REQUEST, "email_invalid");
    }
    if email.eq_ignore_ascii_case(&user.email) {
        return error(StatusCode::CONFLICT, "same_email");
    }
    // The limits of sign-in codes, under their own keys.
    let key = format!("change:{}", email.to_lowercase());
    if !limit::allow_both(&auth.limits.per_email, &key, &auth.limits.total, "") {
        return error(StatusCode::TOO_MANY_REQUESTS, "too_many_requests");
    }
    match super::store::account_email(&auth.db, email).await {
        Ok(Some(_)) => return error(StatusCode::CONFLICT, "email_taken"),
        Ok(None) => {}
        Err(e) => return internal(&e),
    }
    let code = match secret::new_code() {
        Ok(c) => c,
        Err(e) => return internal(&e),
    };
    let stored = sqlx::query!(
        "insert into email_changes (user_id, email, sent_to, code_hash, expires_at)
         values ($1, $2::text::citext, $2, $3, now() + $4 * interval '1 second')
         on conflict (user_id) do update
           set email = excluded.email, sent_to = excluded.sent_to, code_hash = excluded.code_hash,
               expires_at = excluded.expires_at, attempts = 0, created_at = now()",
        user.id,
        email,
        secret::code_digest(&auth.key, email, &code),
        CODE_TTL.as_secs_f64(),
    )
    .execute(&auth.db)
    .await;
    if let Err(e) = stored {
        return internal(&e);
    }
    if let Err(e) = auth
        .mailer
        .send(mail::email_change_mail(email, &secret::display_code(&code)))
        .await
    {
        tracing::warn!(error = %e, "account: change mail not sent");
        return error(StatusCode::BAD_GATEWAY, "mail_failed");
    }
    (StatusCode::ACCEPTED, Json(json!({ "sent": true }))).into_response()
}

#[derive(Deserialize)]
pub(super) struct EmailConfirm {
    email: String,
    code: String,
}

/// `POST /auth/account/email` `{email, code}`: `{user}` with the new address
/// (the spelling the code went to); 401 `code_invalid` (a wrong code counts
/// one attempt; the last allowed one drops the change), 409 `email_taken`
/// (registered meanwhile).
pub(super) async fn email_confirm(
    State(auth): State<Option<Auth>>,
    headers: HeaderMap,
    Json(body): Json<EmailConfirm>,
) -> Response {
    let (auth, user) = match signed_in(auth.as_ref(), &headers).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let Some(code) = secret::canonical_code(&body.code) else {
        return error(StatusCode::UNAUTHORIZED, "code_invalid");
    };
    let result: Result<Response, sqlx::Error> = async {
        let mut tx = auth.db.begin().await?;
        let row = sqlx::query!(
            r#"select sent_to, code_hash, attempts, expires_at > now() as "fresh!"
               from email_changes where user_id = $1 and email = $2::text::citext for update"#,
            user.id,
            body.email.trim(),
        )
        .fetch_optional(&mut *tx)
        .await?;
        let Some(row) = row else {
            return Ok(error(StatusCode::UNAUTHORIZED, "code_invalid"));
        };
        if !(row.fresh && secret::code_matches(&auth.key, &row.sent_to, &code, &row.code_hash)) {
            if !row.fresh || row.attempts + 1 >= MAX_ATTEMPTS {
                sqlx::query!("delete from email_changes where user_id = $1", user.id)
                    .execute(&mut *tx)
                    .await?;
            } else {
                sqlx::query!("update email_changes set attempts = attempts + 1 where user_id = $1", user.id)
                    .execute(&mut *tx)
                    .await?;
            }
            tx.commit().await?;
            return Ok(error(StatusCode::UNAUTHORIZED, "code_invalid"));
        }
        sqlx::query!("delete from email_changes where user_id = $1", user.id)
            .execute(&mut *tx)
            .await?;
        // Registered meanwhile by another account: the unique address wins.
        let taken = sqlx::query_scalar!(
            r#"select exists (select 1 from users where email = $1::text::citext and id <> $2) as "taken!""#,
            row.sent_to,
            user.id
        )
        .fetch_one(&mut *tx)
        .await?;
        if taken {
            tx.commit().await?;
            return Ok(error(StatusCode::CONFLICT, "email_taken"));
        }
        sqlx::query!("update users set email = $2::text::citext where id = $1", user.id, row.sent_to)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        let changed = User { email: row.sent_to, ..user };
        Ok(private(Json(json!({ "user": changed })).into_response()))
    }
    .await;
    result.unwrap_or_else(|e| internal(&e))
}

#[derive(Deserialize)]
pub(super) struct Delete {
    confirm: String,
}

/// `DELETE /auth/account` `{confirm}` (the address, any case): 204, the
/// session cookie cleared; 422 `confirm_mismatch`, 409 `root` / `last_admin`
/// `{projects}` (active projects the account is the only admin of).
pub(super) async fn delete(
    State(auth): State<Option<Auth>>,
    headers: HeaderMap,
    Json(body): Json<Delete>,
) -> Response {
    let (auth, user) = match signed_in(auth.as_ref(), &headers).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    if !body.confirm.trim().eq_ignore_ascii_case(&user.email) {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "confirm_mismatch");
    }
    if user.is_root {
        return error(StatusCode::CONFLICT, "root");
    }
    let result: Result<Response, sqlx::Error> = async {
        let mut tx = auth.db.begin().await?;
        // The user row first: a membership change waits for the deletion.
        sqlx::query!("select id from users where id = $1 for update", user.id)
            .fetch_one(&mut *tx)
            .await?;
        let last = sqlx::query_scalar!(
            r#"select p.id from projects p
               join project_members m on m.project_id = p.id and m.user_id = $1 and m.role = 'admin'
               where p.is_active and not exists (
                 select 1 from project_members o
                 where o.project_id = p.id and o.role = 'admin' and o.user_id <> $1)
               order by p.id"#,
            user.id
        )
        .fetch_all(&mut *tx)
        .await?;
        if !last.is_empty() {
            return Ok(private(
                (
                    StatusCode::CONFLICT,
                    Json(json!({ "error": "last_admin", "projects": last })),
                )
                    .into_response(),
            ));
        }
        sqlx::query!("delete from users where id = $1", user.id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        let mut res = StatusCode::NO_CONTENT.into_response();
        res.headers_mut()
            .insert(header::SET_COOKIE, auth.cookie("", 0));
        Ok(res)
    }
    .await;
    result.unwrap_or_else(|e| internal(&e))
}
