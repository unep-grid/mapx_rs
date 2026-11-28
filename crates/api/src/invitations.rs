// SPDX-License-Identifier: GPL-3.0-or-later
//! Invitations to a project (docs/projects.md, "Invitations"; D-17).
//!
//! - `POST /projects/{id}/invitations` `{email, message?}` (admins): stores
//!   the invitation and mails the link `MAPX_APP_URL/?project=<id>&invitation=<token>`,
//!   with the legacy text (`project_invite_message*`) or the admin's message
//!   (plain text; `{{link}}` marks where the link goes). A new invitation of
//!   the same address replaces the open one; mail volume is capped.
//! - `POST /projects/invitations/preview` `{token}`: what the link is for
//!   (project, address, whether the caller is that address) while it is
//!   open; only its state once spent or expired.
//! - `POST /projects/invitations/accept` `{token}`: a session of the invited
//!   address joins the project as a member (a higher role is kept). The link
//!   is used once and never signs anyone in.
//!
//! The token travels in JSON bodies only (never in API paths, so never in
//! logs), and a JSON body needs a CORS preflight from any other origin.

use axum::Json;
use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::json;
use sqlx::PgPool;

use crate::auth::mail::{Mail, language};
use crate::auth::secret;
use crate::authz::{self, Refusal, Role};
use crate::project_mail::{escape, project_name, project_url, text};
use crate::projects::{ProjectsState, internal, personal, unavailable};

/// Validity of a link, days.
const VALID_DAYS: i32 = 14;
/// Longest message of an admin, characters.
const MESSAGE_MAX: usize = 5000;
/// Invitations one admin may send in an hour.
const PER_INVITER_HOUR: i64 = 20;
/// Invitations of one address to one project in a day.
const PER_ADDRESS_DAY: i64 = 3;

#[derive(Debug, Deserialize)]
pub struct InviteBody {
    email: String,
    #[serde(default)]
    message: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct TokenBody {
    token: String,
}

fn error(status: StatusCode, code: &str) -> Response {
    personal((status, Json(json!({ "error": code }))).into_response())
}

/// The mail body: the admin's message (escaped, line breaks kept) or the
/// legacy text, with the link in place of `{{link}}` (at the end if absent).
/// Returns the HTML and the plain text, both holding the URL.
fn invitation_body(lang: &str, name: &str, url: &str, message: Option<&str>) -> (String, String) {
    let label = text(lang, "project_invite_message_accept").replace("{{project}}", name);
    let template = message.map_or_else(|| text(lang, "project_invite_message"), str::to_owned);
    let template = if template.contains("{{link}}") {
        template
    } else {
        format!("{template}\n\n{{{{link}}}}")
    };
    let html = escape(&template)
        .replace("{{projectName}}", &escape(name))
        .replace('\n', "<br>")
        .replace(
            "{{link}}",
            &format!("<a href=\"{}\">{}</a>", escape(url), escape(&label)),
        );
    // The text part: the same words, the URL itself in place of the link.
    let plain = template
        .replace("{{projectName}}", name)
        .replace("{{link}}", &format!("{label}: {url}"));
    (html, plain)
}

enum Issued {
    Done { expires_at: String },
    Refused(StatusCode, &'static str),
}

/// Under the project lock: the caller still an admin, the address not a
/// member, the quotas; then the invitation, replacing an open one.
async fn issue(
    db: &PgPool,
    project: &str,
    user: crate::auth::store::User,
    email: &str,
    token: &str,
) -> Result<Issued, Response> {
    let fail = |e: sqlx::Error| internal(&e);
    let mut tx = db.begin().await.map_err(fail)?;
    sqlx::query!(
        "select pg_advisory_xact_lock(hashtext('mapx.members.' || $1))",
        project
    )
    .execute(&mut *tx)
    .await
    .map_err(fail)?;
    let role = authz::project_role(&mut *tx, Some(&user), project)
        .await
        .map_err(fail)?;
    authz::require(Some(&user), role, Role::Admin).map_err(|r| personal(r.into_response()))?;
    let counts = sqlx::query!(
        r#"select
             exists (select 1 from project_members m join users u on u.id = m.user_id
                     where m.project_id = $1 and u.email = $2::text::citext) as "member!",
             (select count(*) from project_invitations
              where invited_by = $3 and created_at > now() - interval '1 hour') as "by_inviter!",
             (select count(*) from project_invitations
              where project_id = $1 and email = $2::text::citext
                and created_at > now() - interval '1 day') as "to_address!""#,
        project,
        email,
        user.id
    )
    .fetch_one(&mut *tx)
    .await
    .map_err(fail)?;
    if counts.member {
        tx.rollback().await.map_err(fail)?;
        return Ok(Issued::Refused(StatusCode::CONFLICT, "already_member"));
    }
    if counts.by_inviter >= PER_INVITER_HOUR || counts.to_address >= PER_ADDRESS_DAY {
        tx.rollback().await.map_err(fail)?;
        return Ok(Issued::Refused(
            StatusCode::TOO_MANY_REQUESTS,
            "too_many_requests",
        ));
    }
    // One open invitation per address and project: the new link replaces it
    // (the old one expires; kept, it still counts in the quota).
    sqlx::query!(
        "update project_invitations set expires_at = now()
         where project_id = $1 and email = $2::text::citext
           and accepted_at is null and expires_at > now()",
        project,
        email
    )
    .execute(&mut *tx)
    .await
    .map_err(fail)?;
    let expires_at = sqlx::query_scalar!(
        r#"insert into project_invitations (project_id, email, token_hash, invited_by, expires_at)
           values ($1, $2::text::citext, $3, $4, now() + make_interval(days => $5))
           returning to_json(expires_at) #>> '{}' as "expires_at!""#,
        project,
        email,
        secret::token_digest(token),
        user.id,
        VALID_DAYS,
    )
    .fetch_one(&mut *tx)
    .await
    .map_err(fail)?;
    tx.commit().await.map_err(fail)?;
    Ok(Issued::Done { expires_at })
}

/// `POST /projects/{id}/invitations`: admins only.
pub(crate) async fn invite(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Result<Json<InviteBody>, JsonRejection>,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    let role = match authz::project_role(auth.db(), user.as_ref(), &id).await {
        Ok(r) => r,
        Err(e) => return internal(&e),
    };
    if let Err(r) = authz::require(user.as_ref(), role, Role::Admin) {
        return personal(r.into_response());
    }
    let Some(user) = user else {
        return personal(Refusal::SignInRequired.into_response());
    };
    let Ok(Json(InviteBody { email, message })) = body else {
        return error(StatusCode::BAD_REQUEST, "bad_request");
    };
    let email = email.trim().to_owned();
    if email.len() > 254 || email.parse::<lettre::Address>().is_err() {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "email_invalid");
    }
    let message = message.filter(|m| !m.trim().is_empty());
    if message
        .as_ref()
        .is_some_and(|m| m.chars().count() > MESSAGE_MAX)
    {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "message_too_long");
    }
    let Ok(token) = secret::new_token() else {
        return internal(&"random source");
    };
    let expires_at = match issue(auth.db(), &id, user, &email, &token).await {
        Ok(Issued::Done { expires_at }) => expires_at,
        Ok(Issued::Refused(status, code)) => return error(status, code),
        Err(res) => return res,
    };
    let details = sqlx::query!(
        r#"select p.title, (select u.language from users u where u.email = $2::text::citext) as language
           from projects p where p.id = $1"#,
        id,
        email
    )
    .fetch_one(auth.db())
    .await;
    let details = match details {
        Ok(d) => d,
        Err(e) => return internal(&e),
    };
    // The invitee's language when the address has an account, else English.
    let lang = language(details.language.as_deref());
    let name = project_name(&details.title, lang, &id);
    let link = format!("{}&invitation={token}", project_url(state.app_url(), &id));
    let (html, plain) = invitation_body(lang, &name, &link, message.as_deref());
    let mail = Mail {
        to: email.clone(),
        subject: text(lang, "project_invite_message_subject").replace("{{project}}", &name),
        text: plain,
        html,
    };
    if let Err(e) = auth.mailer().send(mail).await {
        tracing::warn!(error = %e, "invitations: mail");
        return error(StatusCode::BAD_GATEWAY, "mail_failed");
    }
    personal(
        (
            StatusCode::CREATED,
            Json(json!({ "email": email, "expiresAt": expires_at })),
        )
            .into_response(),
    )
}

/// `POST /projects/invitations/preview` `{token}`.
pub(crate) async fn preview(
    State(state): State<ProjectsState>,
    headers: HeaderMap,
    body: Result<Json<TokenBody>, JsonRejection>,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let Ok(Json(TokenBody { token })) = body else {
        return error(StatusCode::BAD_REQUEST, "bad_request");
    };
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    let row = sqlx::query!(
        r#"select i.project_id, i.email::text as "email!", p.title,
                  i.accepted_at is not null as "accepted!", i.expires_at < now() as "expired!",
                  i.email = $2::text::citext as "for_caller?"
           from project_invitations i join projects p on p.id = i.project_id
           where i.token_hash = $1 and p.is_active"#,
        secret::token_digest(&token),
        user.as_ref().map(|u| u.email.as_str()),
    )
    .fetch_optional(auth.db())
    .await;
    match row {
        // Spent or expired: its state only, nothing of the project or address.
        Ok(Some(r)) if r.accepted => personal(Json(json!({ "state": "accepted" })).into_response()),
        Ok(Some(r)) if r.expired => personal(Json(json!({ "state": "expired" })).into_response()),
        Ok(Some(r)) => personal(
            Json(json!({
                "state": "open",
                "projectId": r.project_id,
                "projectTitle": r.title,
                "email": r.email,
                // Same rule as the accept route (citext); null when signed out.
                "forYou": r.for_caller,
            }))
            .into_response(),
        ),
        Ok(None) => personal(Refusal::NotFound.into_response()),
        Err(e) => internal(&e),
    }
}

/// `POST /projects/invitations/accept` `{token}`.
pub(crate) async fn accept(
    State(state): State<ProjectsState>,
    headers: HeaderMap,
    body: Result<Json<TokenBody>, JsonRejection>,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let Ok(Json(TokenBody { token })) = body else {
        return error(StatusCode::BAD_REQUEST, "bad_request");
    };
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    let fail = |e: sqlx::Error| internal(&e);
    let mut tx = match auth.db().begin().await {
        Ok(t) => t,
        Err(e) => return fail(e),
    };
    let row = sqlx::query!(
        r#"select i.id, i.project_id, i.accepted_by, i.accepted_at is not null as "spent!",
                  i.expires_at < now() as "expired!",
                  i.email = $2::text::citext as "for_caller?"
           from project_invitations i join projects p on p.id = i.project_id
           where i.token_hash = $1 and p.is_active
           for update of i"#,
        secret::token_digest(&token),
        user.as_ref().map(|u| u.email.as_str()),
    )
    .fetch_optional(&mut *tx)
    .await;
    // Each refusal below ends the transaction first: the invitation row lock
    // never outlives the answer.
    let invitation = match row {
        Ok(Some(r)) => r,
        Ok(None) => {
            let _ = tx.rollback().await;
            return personal(Refusal::NotFound.into_response());
        }
        Err(e) => return fail(e),
    };
    let Some(user) = user else {
        let _ = tx.rollback().await;
        return personal(Refusal::SignInRequired.into_response());
    };
    let joined = || personal(Json(json!({ "projectId": invitation.project_id })).into_response());
    // Spent: success again only for the account that used it.
    if invitation.spent {
        let _ = tx.rollback().await;
        return if invitation.accepted_by == Some(user.id) {
            joined()
        } else {
            error(StatusCode::CONFLICT, "used")
        };
    }
    if invitation.for_caller != Some(true) {
        let _ = tx.rollback().await;
        return error(StatusCode::FORBIDDEN, "wrong_account");
    }
    if invitation.expired {
        let _ = tx.rollback().await;
        return error(StatusCode::GONE, "expired");
    }
    let done = sqlx::query!(
        "insert into project_members (project_id, user_id, role) values ($1, $2, 'member')
         on conflict do nothing",
        invitation.project_id,
        user.id
    )
    .execute(&mut *tx)
    .await;
    if let Err(e) = done {
        return fail(e);
    }
    let spent = sqlx::query!(
        "update project_invitations set accepted_at = now(), accepted_by = $2 where id = $1",
        invitation.id,
        user.id
    )
    .execute(&mut *tx)
    .await;
    if let Err(e) = spent {
        return fail(e);
    }
    if let Err(e) = tx.commit().await {
        return fail(e);
    }
    joined()
}

#[cfg(test)]
mod tests {
    use super::invitation_body;

    #[test]
    fn the_legacy_text_carries_the_project_and_the_link_in_both_parts() {
        let (html, plain) = invitation_body("en", "A&B", "http://x/?project=P&invitation=t", None);
        assert!(html.contains("A&amp;B"), "{html}");
        assert!(
            html.contains("href=\"http://x/?project=P&amp;invitation=t\""),
            "{html}"
        );
        assert!(!html.contains("{{"), "{html}");
        assert!(
            plain.contains("http://x/?project=P&invitation=t"),
            "{plain}"
        );
        assert!(plain.contains("A&B"), "{plain}");
    }

    #[test]
    fn no_placeholder_is_left_in_any_language() {
        for lang in ["fr", "ar", "zh"] {
            let (html, plain) = invitation_body(lang, "P", "http://x", None);
            assert!(!html.contains("{{"), "{lang}");
            assert!(plain.contains("http://x"), "{lang}");
        }
    }
}
