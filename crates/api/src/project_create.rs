// SPDX-License-Identifier: GPL-3.0-or-later
//! Project creation (docs/projects.md, "Creation"), as legacy MapX
//! (`api/modules/project/create.js`, `validate.js`): root and the project
//! creators (`MAPX_PROJECT_CREATOR_IDS`) create a project from an English
//! name of 3 to 50 characters, not the title of another project. The id is
//! `MX-XXX-XXX-XXX-XXX-XXX` (capitals and digits); the creator is admin and
//! contact; the project starts private, on the whole world.

use axum::Json;
use axum::extract::State;
use axum::extract::rejection::JsonRejection;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::json;

use crate::authz::Refusal;
use crate::projects::{ProjectsState, internal, personal, unavailable, visible};

const NAME_MIN: usize = 3;
const NAME_MAX: usize = 50;
const ID_ALPHABET: &[u8; 36] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

#[derive(Debug, Deserialize)]
pub struct CreateBody {
    name: String,
}

fn error(status: StatusCode, code: &str) -> Response {
    personal((status, Json(json!({ "error": code }))).into_response())
}

/// A new project id: `MX-` and five groups of three capitals or digits.
fn new_id() -> Result<String, getrandom::Error> {
    let mut id = String::from("MX");
    let mut picked = 0;
    while picked < 15 {
        let mut b = [0u8; 32];
        getrandom::fill(&mut b)?;
        for byte in b {
            // 252 = 7 × 36: no bias.
            if byte >= 252 || picked == 15 {
                continue;
            }
            if picked % 3 == 0 {
                id.push('-');
            }
            id.push(char::from(ID_ALPHABET[usize::from(byte % 36)]));
            picked += 1;
        }
    }
    Ok(id)
}

enum Created {
    Done(Box<crate::projects::ProjectItem>),
    Taken,
}

/// Under the lock of title changes (settings saves take it too): the name
/// free in every language, then the project and its creator as admin and
/// contact.
async fn insert(
    db: &sqlx::PgPool,
    name: &str,
    creator: &crate::auth::store::User,
) -> sqlx::Result<Created> {
    let mut tx = db.begin().await?;
    sqlx::query!("select pg_advisory_xact_lock(hashtext('mapx.project_settings'))")
        .execute(&mut *tx)
        .await?;
    let taken = sqlx::query_scalar!(
        r#"select exists (select 1 from projects p, jsonb_each_text(p.title) t
                          where lower(t.value) = lower($1)) as "taken!""#,
        name
    )
    .fetch_one(&mut *tx)
    .await?;
    if taken {
        tx.rollback().await?;
        return Ok(Created::Taken);
    }
    let id = loop {
        let id = new_id().map_err(|e| sqlx::Error::Protocol(format!("random source: {e}")))?;
        let free = sqlx::query_scalar!(
            r#"select not exists (select 1 from projects where id = $1) as "free!""#,
            id
        )
        .fetch_one(&mut *tx)
        .await?;
        if free {
            break id;
        }
    };
    sqlx::query!(
        r#"insert into projects (id, title, description, is_public, is_active, creator_id,
                                 created_at, modified_at, map_position, map_projection,
                                 map_boundary_type)
           values ($1, jsonb_build_object('en', $2::text), '{}', false, true, $3, now(), now(),
                   '{"lat": 0, "lng": 0, "z": 1}', '{"name": "mercator", "disableGlobe": false}',
                   'un')"#,
        id,
        name,
        creator.id
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        "insert into project_members (project_id, user_id, role) values ($1, $2, 'admin')",
        id,
        creator.id
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        "insert into project_contacts (project_id, user_id) values ($1, $2)",
        id,
        creator.id
    )
    .execute(&mut *tx)
    .await?;
    // The answer is read before the commit: a project exists only with it.
    let item = visible(&mut *tx, Some(creator), Some(&id))
        .await?
        .pop()
        .ok_or_else(|| sqlx::Error::Protocol("created project not visible".into()))?;
    tx.commit().await?;
    Ok(Created::Done(Box::new(item)))
}

/// `POST /projects` `{name}`: 201 with the project as listed.
pub(crate) async fn create(
    State(state): State<ProjectsState>,
    headers: HeaderMap,
    body: Result<Json<CreateBody>, JsonRejection>,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    let Some(user) = user else {
        return personal(Refusal::SignInRequired.into_response());
    };
    if !user.is_project_creator {
        return personal(Refusal::Forbidden.into_response());
    }
    let Ok(Json(CreateBody { name })) = body else {
        return error(StatusCode::BAD_REQUEST, "bad_request");
    };
    let name = name.trim();
    if !(NAME_MIN..=NAME_MAX).contains(&name.chars().count()) {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "name_length");
    }
    match insert(auth.db(), name, &user).await {
        Ok(Created::Done(item)) => personal((StatusCode::CREATED, Json(item)).into_response()),
        Ok(Created::Taken) => error(StatusCode::CONFLICT, "name_taken"),
        Err(e) => internal(&e),
    }
}

#[cfg(test)]
mod tests {
    use super::new_id;

    #[test]
    fn ids_have_the_legacy_shape() {
        for _ in 0..50 {
            let id = new_id().expect("id");
            assert_eq!(id.len(), 2 + 5 * 4, "{id}");
            let parts: Vec<&str> = id.split('-').collect();
            assert_eq!(parts[0], "MX");
            assert!(parts[1..].iter().all(|p| {
                p.len() == 3
                    && p.bytes()
                        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
            }));
        }
    }
}
