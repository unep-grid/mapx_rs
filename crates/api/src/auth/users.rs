// SPDX-License-Identifier: GPL-3.0-or-later
//! Root user management (docs/auth.md, "Users"): root lists and searches the
//! accounts, disables one (the legacy `hidden` flag: no sign-in, its
//! sessions and pending codes end) or enables it again, and deletes one with
//! the guards of an account deletion (`account::delete_user`). A root
//! account (configuration ids) is never disabled nor deleted here; root's
//! own account goes through its account panel.

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::json;

use super::account::{Deleted, delete_user, sole_admin_of};
use super::store::User;
use super::{Auth, error, internal, unavailable};

const MAX_LIMIT: i64 = 100;

/// Root, or the answer for anyone else.
async fn root(auth: Option<&Auth>, headers: &HeaderMap) -> Result<(Auth, User), Response> {
    let Some(auth) = auth else {
        return Err(unavailable());
    };
    match auth.user(headers).await {
        Ok(Some(u)) if u.is_root => Ok((auth.clone(), u)),
        Ok(Some(_)) => Err(error(StatusCode::FORBIDDEN, "forbidden")),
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

#[derive(Deserialize)]
pub(super) struct ListQuery {
    #[serde(default)]
    q: String,
    #[serde(default)]
    offset: i64,
    limit: Option<i64>,
}

/// `GET /users?q=&offset=&limit=`: `{users: [{id, email, isValidated,
/// isDisabled, lastVisitAt, language, projects, isRoot, isProjectCreator}],
/// total}`, by address; `q` part of the address (any case); root only.
pub(super) async fn list(
    State(auth): State<Option<Auth>>,
    headers: HeaderMap,
    Query(q): Query<ListQuery>,
) -> Response {
    let (auth, _) = match root(auth.as_ref(), &headers).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let limit = q.limit.unwrap_or(50);
    if !(1..=MAX_LIMIT).contains(&limit) || q.offset < 0 || q.q.chars().count() > 200 {
        return error(StatusCode::BAD_REQUEST, "bad_query");
    }
    // A pattern from the caller's text: its wildcards are literal.
    let pattern = format!(
        "%{}%",
        q.q.trim()
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_")
    );
    let rows = sqlx::query!(
        r#"select u.id, u.email::text as "email!", u.is_validated, u.is_hidden, u.language,
                  to_json(u.last_visit_at) #>> '{}' as last_visit_at,
                  (select count(*) from project_members m where m.user_id = u.id) as "projects!"
           from users u
           where u.email::text ilike $1
           order by u.email
           offset $2 limit $3"#,
        pattern,
        q.offset,
        limit,
    )
    .fetch_all(&auth.db)
    .await;
    let rows = match rows {
        Ok(r) => r,
        Err(e) => return internal(&e),
    };
    // Counted apart: right also past the last page.
    let total = match sqlx::query_scalar!(
        r#"select count(*) as "n!" from users where email::text ilike $1"#,
        pattern
    )
    .fetch_one(&auth.db)
    .await
    {
        Ok(n) => n,
        Err(e) => return internal(&e),
    };
    let users: Vec<_> = rows
        .into_iter()
        .map(|r| {
            let flags = auth.with_root_flag(User {
                id: r.id,
                email: r.email.clone(),
                language: r.language.clone(),
                is_root: false,
                is_project_creator: false,
                is_developer: false,
            });
            json!({
                "id": r.id,
                "email": r.email,
                "isValidated": r.is_validated,
                "isDisabled": r.is_hidden,
                "lastVisitAt": r.last_visit_at,
                "language": r.language,
                "projects": r.projects,
                "isRoot": flags.is_root,
                "isProjectCreator": flags.is_project_creator,
            })
        })
        .collect();
    private(Json(json!({ "users": users, "total": total })).into_response())
}

#[derive(Deserialize)]
pub(super) struct Disabled {
    disabled: bool,
}

/// `PUT /users/{id}/disabled` `{disabled}`: `{disabled}`; disabling ends the
/// account's sessions and pending codes; 404, 409 `root`.
pub(super) async fn set_disabled(
    State(auth): State<Option<Auth>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<Disabled>,
) -> Response {
    let (auth, _) = match root(auth.as_ref(), &headers).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    if auth.roots.contains(&id) {
        return error(StatusCode::CONFLICT, "root");
    }
    let result: Result<Result<(), Response>, sqlx::Error> = async {
        let mut tx = auth.db.begin().await?;
        // A disabled account cannot act: never the last admin of a project.
        if body.disabled {
            let last = sole_admin_of(&mut tx, id).await?;
            if !last.is_empty() {
                tx.rollback().await?;
                return Ok(Err(private(
                    (
                        StatusCode::CONFLICT,
                        Json(json!({ "error": "last_admin", "projects": last })),
                    )
                        .into_response(),
                )));
            }
        }
        // The date of the legacy flag is kept while disabled (no drift).
        let email = sqlx::query_scalar!(
            r#"update users set is_hidden = $2,
                 hidden_at = case when $2 then coalesce(hidden_at, now()) end
               where id = $1 returning email::text as "email!""#,
            id,
            body.disabled
        )
        .fetch_optional(&mut *tx)
        .await?;
        let Some(email) = email else {
            tx.rollback().await?;
            return Ok(Err(error(StatusCode::NOT_FOUND, "not_found")));
        };
        if body.disabled {
            sqlx::query!("delete from sessions where user_id = $1", id)
                .execute(&mut *tx)
                .await?;
            sqlx::query!(
                "delete from auth_codes where email = $1::text::citext",
                email
            )
            .execute(&mut *tx)
            .await?;
            sqlx::query!("delete from email_changes where user_id = $1", id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(Ok(()))
    }
    .await;
    match result {
        Ok(Ok(())) => private(Json(json!({ "disabled": body.disabled })).into_response()),
        Ok(Err(r)) => r,
        Err(e) => internal(&e),
    }
}

/// `DELETE /users/{id}`: 204; 404, 409 `root` (a root account, root's own
/// included: its account panel refuses it too) / `last_admin` `{projects}`.
pub(super) async fn delete(
    State(auth): State<Option<Auth>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Response {
    let (auth, _) = match root(auth.as_ref(), &headers).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    if auth.roots.contains(&id) {
        return error(StatusCode::CONFLICT, "root");
    }
    match delete_user(&auth.db, id).await {
        Ok(Deleted::Done) => StatusCode::NO_CONTENT.into_response(),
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
