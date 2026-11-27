// SPDX-License-Identifier: GPL-3.0-or-later
//! Invitations to a project (docs/projects.md, "Invitations"; D-17).
//!
//! - `POST /projects/{id}/invitations` `{email, message?}` (admins): stores
//!   the invitation and mails the link `MAPX_APP_URL/?project=<id>&invitation=<token>`,
//!   with the legacy text (`project_invite_message*`) or the admin's message
//!   (plain text; `{{link}}` marks where the link goes).
//! - `GET /projects/invitations/{token}`: what the link is for (project,
//!   address, `open` / `accepted` / `expired`), to anyone holding it.
//! - `POST /projects/invitations/{token}/accept`: a session of the invited
//!   address joins the project as a member (a higher role is kept). The link
//!   is used once and never signs anyone in.

use axum::Json;
use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::json;

use crate::auth::mail::{Mail, language, text_of};
use crate::auth::secret;
use crate::authz::{self, Refusal, Role};
use crate::project_mail::{escape, project_name, project_url, text};
use crate::projects::{ProjectsState, internal, personal, unavailable};

/// Validity of a link, days.
const VALID_DAYS: i32 = 14;
/// Longest message of an admin, characters.
const MESSAGE_MAX: usize = 5000;

#[derive(Debug, Deserialize)]
pub struct InviteBody {
    email: String,
    #[serde(default)]
    message: Option<String>,
}

fn error(status: StatusCode, code: &str) -> Response {
    personal((status, Json(json!({ "error": code }))).into_response())
}

/// The mail body: the admin's message (escaped, line breaks kept) or the
/// legacy text, with the link in place of `{{link}}` (at the end if absent).
fn invitation_html(lang: &str, name: &str, link_url: &str, message: Option<&str>) -> String {
    let link = format!(
        "<a href=\"{}\">{}</a>",
        escape(link_url),
        escape(&text(lang, "project_invite_message_accept").replace("{{project}}", name))
    );
    let template = message.map_or_else(|| text(lang, "project_invite_message"), str::to_owned);
    let body = escape(&template)
        .replace("{{projectName}}", &escape(name))
        .replace('\n', "<br>");
    if body.contains("{{link}}") {
        body.replace("{{link}}", &link)
    } else {
        format!("{body}<br><br>{link}")
    }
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
    let inviter = match authz::require(user.as_ref(), role, Role::Admin) {
        Ok(_) => user.map(|u| u.id),
        Err(r) => return personal(r.into_response()),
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
    let known = sqlx::query!(
        r#"select u.language,
                  exists (select 1 from project_members m
                          where m.project_id = $2 and m.user_id = u.id) as "member!"
           from users u where u.email = $1::text::citext"#,
        email,
        id
    )
    .fetch_optional(auth.db())
    .await;
    let known = match known {
        Ok(k) => k,
        Err(e) => return internal(&e),
    };
    if known.as_ref().is_some_and(|k| k.member) {
        return error(StatusCode::CONFLICT, "already_member");
    }
    let Ok(token) = secret::new_token() else {
        return internal(&"random source");
    };
    let saved = sqlx::query!(
        r#"insert into project_invitations (project_id, email, token_hash, invited_by, expires_at)
           values ($1, $2::text::citext, $3, $4, now() + make_interval(days => $5))
           returning to_json(expires_at) #>> '{}' as "expires_at!",
                     (select title from projects where id = $1) as "title!""#,
        id,
        email,
        secret::token_digest(&token),
        inviter,
        VALID_DAYS,
    )
    .fetch_one(auth.db())
    .await;
    let saved = match saved {
        Ok(s) => s,
        Err(e) => return internal(&e),
    };
    // The invitee's language when the address has an account, else English.
    let lang = language(known.and_then(|k| k.language).as_deref());
    let name = project_name(&saved.title, lang, &id);
    let link = format!("{}&invitation={token}", project_url(state.app_url(), &id));
    let html = invitation_html(lang, &name, &link, message.as_deref());
    let mail = Mail {
        to: email.clone(),
        subject: text(lang, "project_invite_message_subject").replace("{{project}}", &name),
        text: text_of(&html),
        html,
    };
    if let Err(e) = auth.mailer().send(mail).await {
        tracing::warn!(error = %e, "invitations: mail");
        return error(StatusCode::BAD_GATEWAY, "mail_failed");
    }
    personal(
        (
            StatusCode::CREATED,
            Json(json!({ "email": email, "expiresAt": saved.expires_at })),
        )
            .into_response(),
    )
}

/// `GET /projects/invitations/{token}`.
pub(crate) async fn preview(
    State(state): State<ProjectsState>,
    Path(token): Path<String>,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let row = sqlx::query!(
        r#"select i.project_id, i.email::text as "email!", p.title,
                  i.accepted_at is not null as "accepted!", i.expires_at < now() as "expired!"
           from project_invitations i join projects p on p.id = i.project_id
           where i.token_hash = $1 and p.is_active"#,
        secret::token_digest(&token)
    )
    .fetch_optional(auth.db())
    .await;
    match row {
        Ok(Some(r)) => {
            let state = if r.accepted {
                "accepted"
            } else if r.expired {
                "expired"
            } else {
                "open"
            };
            personal(
                Json(json!({
                    "projectId": r.project_id,
                    "projectTitle": r.title,
                    "email": r.email,
                    "state": state,
                }))
                .into_response(),
            )
        }
        Ok(None) => personal(Refusal::NotFound.into_response()),
        Err(e) => internal(&e),
    }
}

/// `POST /projects/invitations/{token}/accept`.
pub(crate) async fn accept(
    State(state): State<ProjectsState>,
    Path(token): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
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
        r#"select i.id, i.project_id, i.email::text as "email!", i.accepted_by,
                  i.expires_at < now() as "expired!"
           from project_invitations i join projects p on p.id = i.project_id
           where i.token_hash = $1 and p.is_active
           for update of i"#,
        secret::token_digest(&token)
    )
    .fetch_optional(&mut *tx)
    .await;
    let invitation = match row {
        Ok(Some(r)) => r,
        Ok(None) => return personal(Refusal::NotFound.into_response()),
        Err(e) => return fail(e),
    };
    let Some(user) = user else {
        return personal(Refusal::SignInRequired.into_response());
    };
    let joined = || personal(Json(json!({ "projectId": invitation.project_id })).into_response());
    if !user.email.eq_ignore_ascii_case(&invitation.email) {
        return error(StatusCode::FORBIDDEN, "wrong_account");
    }
    match invitation.accepted_by {
        Some(by) if by == user.id => return joined(),
        Some(_) => return error(StatusCode::CONFLICT, "used"),
        None => {}
    }
    if invitation.expired {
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
    use super::invitation_html;

    #[test]
    fn the_legacy_text_carries_the_project_and_the_link() {
        let html = invitation_html("en", "A&B", "http://x/?project=P&invitation=t", None);
        assert!(html.contains("A&amp;B"), "{html}");
        assert!(
            html.contains("href=\"http://x/?project=P&amp;invitation=t\""),
            "{html}"
        );
        assert!(!html.contains("{{"), "{html}");
    }

    #[test]
    fn no_placeholder_is_left_in_any_language() {
        for lang in ["fr", "ar", "zh"] {
            assert!(
                !invitation_html(lang, "P", "http://x", None).contains("{{"),
                "{lang}"
            );
        }
    }
}
