// SPDX-License-Identifier: GPL-3.0-or-later
//! Project archive, restore and featured rank (docs/projects.md, "Archive"),
//! legacy `setLegacyProject` and `setFeaturedProject`: root and the project
//! creators who can see a project archive and restore it (the legacy
//! `legacy` flag, our `is_legacy`); root features one. A featured project
//! is never archived and an archived one never featured; the default
//! project is never archived. Each change runs under the project row lock.

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use crate::auth::store::User;
use crate::authz::{self, Refusal};
use crate::projects::{ProjectsState, internal, personal, unavailable};

fn error(status: StatusCode, code: &str) -> Response {
    personal((status, Json(json!({ "error": code }))).into_response())
}

/// The signed-in caller allowed by `allowed` (root, or a creator), or the refusal.
async fn caller(
    state: &ProjectsState,
    headers: &HeaderMap,
    allowed: fn(&User) -> bool,
) -> Result<User, Response> {
    let Some(auth) = state.auth() else {
        return Err(unavailable());
    };
    let user = auth.user(headers).await.map_err(|e| internal(&e))?;
    let user = user.ok_or_else(|| personal(Refusal::SignInRequired.into_response()))?;
    if allowed(&user) {
        Ok(user)
    } else {
        Err(personal(Refusal::Forbidden.into_response()))
    }
}

/// `(is_legacy, featured_rank)` of an active project the caller can see,
/// its row locked for the transaction; `None`: 404.
async fn locked(
    tx: &mut sqlx::PgConnection,
    user: &User,
    project: &str,
) -> Result<Option<(bool, Option<i32>)>, sqlx::Error> {
    if authz::project_role(&mut *tx, Some(user), project)
        .await?
        .is_none()
    {
        return Ok(None);
    }
    Ok(sqlx::query!(
        "select is_legacy, featured_rank from projects where id = $1 and is_active for update",
        project
    )
    .fetch_optional(&mut *tx)
    .await?
    .map(|r| (r.is_legacy, r.featured_rank)))
}

/// `PUT /projects/{id}/archived` `{archived}`: `{archived}`; 401, 403 (not a
/// creator), 404, 409 `featured` / `default_project`, 422 `bad_body`.
pub(crate) async fn set_archived(
    State(state): State<ProjectsState>,
    Path(project): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let user = match caller(&state, &headers, |u| u.is_project_creator).await {
        Ok(u) => u,
        Err(r) => return r,
    };
    let Some(archived) = body["archived"].as_bool() else {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "bad_body");
    };
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let result: Result<Result<(), Response>, sqlx::Error> = async {
        let mut tx = auth.db().begin().await?;
        let Some((_, featured)) = locked(&mut tx, &user, &project).await? else {
            tx.rollback().await?;
            return Ok(Err(personal(Refusal::NotFound.into_response())));
        };
        if archived && featured.is_some() {
            tx.rollback().await?;
            return Ok(Err(error(StatusCode::CONFLICT, "featured")));
        }
        if archived && state.default_project() == Some(project.as_str()) {
            tx.rollback().await?;
            return Ok(Err(error(StatusCode::CONFLICT, "default_project")));
        }
        sqlx::query!(
            "update projects set is_legacy = $2, modified_at = now() where id = $1",
            project,
            archived
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(Ok(()))
    }
    .await;
    match result {
        Ok(Ok(())) => personal(Json(json!({ "archived": archived })).into_response()),
        Ok(Err(r)) => r,
        Err(e) => internal(&e),
    }
}

/// Most a featured rank may be (the order of the featured projects).
const MAX_RANK: i64 = 1_000_000;

/// `PUT /projects/{id}/featured` `{featured, rank?}`: `{featuredRank}` (a rank
/// after the last one unless given); root only; 409 `archived`, 422 `bad_body`.
pub(crate) async fn set_featured(
    State(state): State<ProjectsState>,
    Path(project): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let user = match caller(&state, &headers, |u| u.is_root).await {
        Ok(u) => u,
        Err(r) => return r,
    };
    let Some(featured) = body["featured"].as_bool() else {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "bad_body");
    };
    let rank = match &body["rank"] {
        Value::Null => None,
        v => match v
            .as_i64()
            .filter(|r| (0..=MAX_RANK).contains(r))
            .and_then(|r| i32::try_from(r).ok())
        {
            Some(r) => Some(r),
            None => return error(StatusCode::UNPROCESSABLE_ENTITY, "bad_body"),
        },
    };
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let result: Result<Result<Option<i32>, Response>, sqlx::Error> = async {
        let mut tx = auth.db().begin().await?;
        let Some((archived, _)) = locked(&mut tx, &user, &project).await? else {
            tx.rollback().await?;
            return Ok(Err(personal(Refusal::NotFound.into_response())));
        };
        if featured && archived {
            tx.rollback().await?;
            return Ok(Err(error(StatusCode::CONFLICT, "archived")));
        }
        let rank = if featured {
            // One automatic rank at a time: two features at once never read the same last one.
            sqlx::query_scalar!("select pg_advisory_xact_lock(hashtext('mapx.featured_rank'))")
                .fetch_one(&mut *tx)
                .await?;
            // After the last featured one, as legacy (+1000).
            sqlx::query_scalar!(
                r#"update projects
                   set featured_rank = coalesce($2::integer,
                         (select coalesce(max(featured_rank), 0) + 1000 from projects where id <> $1)),
                       modified_at = now()
                   where id = $1 returning featured_rank"#,
                project,
                rank
            )
            .fetch_one(&mut *tx)
            .await?
        } else {
            sqlx::query!("update projects set featured_rank = null, modified_at = now() where id = $1", project)
                .execute(&mut *tx)
                .await?;
            None
        };
        tx.commit().await?;
        Ok(Ok(rank))
    }
    .await;
    match result {
        Ok(Ok(rank)) => personal(Json(json!({ "featuredRank": rank })).into_response()),
        Ok(Err(r)) => r,
        Err(e) => internal(&e),
    }
}
