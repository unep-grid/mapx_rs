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
    Auth, CODE_TTL, MAX_ATTEMPTS, error, internal, mail, secret, unavailable, valid_email,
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

/// The digest of a change code: its purpose is part of the input, so it
/// never matches a sign-in code for the same address.
fn change_digest(key: &[u8], sent_to: &str, code: &str) -> Vec<u8> {
    secret::code_digest(key, &format!("change:{sent_to}"), code)
}

/// `a` and `b` are the same address as the database compares them (citext).
async fn same_address(db: &sqlx::PgPool, a: &str, b: &str) -> sqlx::Result<bool> {
    sqlx::query_scalar!(
        r#"select $1::text::citext = $2::text::citext as "same!""#,
        a,
        b
    )
    .fetch_one(db)
    .await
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
/// address, whether or not another account holds it (an address taken is
/// refused at the confirmation, by its holder only: no enumeration); 400
/// `email_invalid`, 409 `same_email`, 429 (per account and per address).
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
    match same_address(&auth.db, email, &user.email).await {
        Ok(true) => return error(StatusCode::CONFLICT, "same_email"),
        Ok(false) => {}
        Err(e) => return internal(&e),
    }
    // Per account and per new address; never the total of sign-in codes,
    // which one account must not use up for everyone.
    let by_user = format!("change-user:{}", user.id);
    let by_address = format!("change:{}", email.to_lowercase());
    // One limiter, two keys: checked in turn (allow_both locks two limiters).
    if !auth.limits.per_email.allow(&by_user) || !auth.limits.per_email.allow(&by_address) {
        return error(StatusCode::TOO_MANY_REQUESTS, "too_many_requests");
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
        change_digest(&auth.key, email, &code),
        CODE_TTL.as_secs_f64(),
    )
    .execute(&auth.db)
    .await;
    if let Err(e) = stored {
        return internal(&e);
    }
    if let Err(e) = auth
        .mailer
        .send(mail::email_change_mail(
            email,
            &secret::display_code(&code),
            CODE_TTL,
        ))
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
/// (another account holds it). The old address is told; the other sessions
/// of the account end (a stolen one cannot keep the account moved away).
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
            tx.rollback().await?;
            return Ok(error(StatusCode::UNAUTHORIZED, "code_invalid"));
        };
        let right = row.fresh && secret::code_matches(&auth.key, &format!("change:{}", row.sent_to), &code, &row.code_hash);
        if !right {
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
        // Held by another account (or taken at this moment): the unique address wins.
        let updated = sqlx::query!(
            "update users set email = $2::text::citext where id = $1
             and not exists (select 1 from users o where o.email = $2::text::citext and o.id <> $1)",
            user.id,
            row.sent_to
        )
        .execute(&mut *tx)
        .await;
        match updated {
            Ok(r) if r.rows_affected() == 1 => {}
            Ok(_) => {
                tx.commit().await?;
                return Ok(error(StatusCode::CONFLICT, "email_taken"));
            }
            Err(sqlx::Error::Database(e)) if e.code().as_deref() == Some("23505") => {
                tx.rollback().await?;
                return Ok(error(StatusCode::CONFLICT, "email_taken"));
            }
            Err(e) => return Err(e),
        }
        // The other sessions end; this one stays.
        let current = auth.token(&headers).map(secret::token_digest).unwrap_or_default();
        sqlx::query!("delete from sessions where user_id = $1 and token_hash <> $2", user.id, current)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        // The old address is told (a session in other hands cannot move the account silently).
        if let Err(e) = auth.mailer.send(mail::email_changed_notice(&user.email, &row.sent_to)).await {
            tracing::warn!(error = %e, "account: change notice not sent");
        }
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
    match same_address(&auth.db, body.confirm.trim(), &user.email).await {
        Ok(true) => {}
        Ok(false) => return error(StatusCode::UNPROCESSABLE_ENTITY, "confirm_mismatch"),
        Err(e) => return internal(&e),
    }
    if user.is_root {
        return error(StatusCode::CONFLICT, "root");
    }
    match delete_user(&auth.db, user.id).await {
        Ok(Deleted::Done) => {
            let mut res = StatusCode::NO_CONTENT.into_response();
            res.headers_mut()
                .insert(header::SET_COOKIE, auth.cookie("", 0));
            res
        }
        Ok(Deleted::LastAdmin(projects)) => private(
            (
                StatusCode::CONFLICT,
                Json(json!({ "error": "last_admin", "projects": projects })),
            )
                .into_response(),
        ),
        Ok(Deleted::Missing) => error(StatusCode::NOT_FOUND, "not_found"),
        Err(e) => internal(&e),
    }
}

/// The active projects `id` is the only admin of, under the member lock of
/// every project it administers (as `members.rs` takes it, by project id):
/// a role change there waits for the caller's transaction. The administered
/// projects are read again after locking, and new ones locked too, so one
/// becoming administered meanwhile is covered.
pub(crate) async fn sole_admin_of(
    tx: &mut sqlx::PgConnection,
    id: i64,
) -> sqlx::Result<Vec<String>> {
    let mut locked: Vec<String> = Vec::new();
    loop {
        let administered = sqlx::query_scalar!(
            "select project_id from project_members where user_id = $1 and role = 'admin' order by project_id",
            id
        )
        .fetch_all(&mut *tx)
        .await?;
        let new: Vec<String> = administered
            .into_iter()
            .filter(|p| !locked.contains(p))
            .collect();
        if new.is_empty() {
            break;
        }
        for project in new {
            sqlx::query_scalar!(
                "select pg_advisory_xact_lock(hashtext('mapx.members.' || $1))",
                project
            )
            .fetch_one(&mut *tx)
            .await?;
            locked.push(project);
        }
    }
    sqlx::query_scalar!(
        r#"select p.id from projects p
           join project_members m on m.project_id = p.id and m.user_id = $1 and m.role = 'admin'
           where p.is_active and not exists (
             select 1 from project_members o
             where o.project_id = p.id and o.role = 'admin' and o.user_id <> $1)
           order by p.id"#,
        id
    )
    .fetch_all(&mut *tx)
    .await
}

/// The outcome of [`delete_user`].
pub(crate) enum Deleted {
    Done,
    /// The account is the only admin of these active projects.
    LastAdmin(Vec<String>),
    Missing,
}

/// Deletes an account unless it is the last admin of an active project. The
/// member lock of each project it administers is taken first, in order (as
/// `members.rs`): a role change at the same moment waits, so no project is
/// left without an admin. Root (configuration ids) is the callers' check.
pub(crate) async fn delete_user(db: &sqlx::PgPool, id: i64) -> sqlx::Result<Deleted> {
    let mut tx = db.begin().await?;
    let last = sole_admin_of(&mut tx, id).await?;
    if !last.is_empty() {
        // Ended now: its member locks never outlive the answer.
        tx.rollback().await?;
        return Ok(Deleted::LastAdmin(last));
    }
    let gone = sqlx::query!("delete from users where id = $1", id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(if gone.rows_affected() == 1 {
        Deleted::Done
    } else {
        Deleted::Missing
    })
}
