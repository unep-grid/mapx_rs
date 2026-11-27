// SPDX-License-Identifier: GPL-3.0-or-later
//! Project deletion (docs/projects.md, "Deletion"), from the legacy staged
//! deletion (`api/modules/project/delete/`): root and the project creators
//! delete an archived, active project that is not the default one. The
//! analysis lists what goes with it; the deletion needs the English title
//! typed again and runs in one transaction: the project's views, its
//! sources and their data tables, its themes, then the project (members,
//! contacts, invitations and external references follow by cascade).
//!
//! Unlike legacy, a source still drawn or joined by another project blocks
//! the deletion (409 `in_use`) instead of taking that project's views and
//! sources with it.

use axum::Json;
use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::auth::store::User;
use crate::authz::Refusal;
use crate::projects::{ProjectsState, internal, personal, unavailable};

#[derive(Debug, Deserialize)]
pub struct DeleteBody {
    confirm: String,
}

/// What a deletion takes, and what blocks it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Analysis {
    project_id: String,
    title: Value,
    views: Vec<Value>,
    sources: Vec<Value>,
    themes: Vec<Value>,
    used_elsewhere: Vec<Value>,
}

fn error(status: StatusCode, code: &str) -> Response {
    personal((status, Json(json!({ "error": code }))).into_response())
}

/// The signed-in creator (root included), or the refusal.
async fn creator(state: &ProjectsState, headers: &HeaderMap) -> Result<User, Response> {
    let Some(auth) = state.auth() else {
        return Err(unavailable());
    };
    let user = auth.user(headers).await.map_err(|e| internal(&e))?;
    let user = user.ok_or_else(|| personal(Refusal::SignInRequired.into_response()))?;
    if user.is_project_creator {
        Ok(user)
    } else {
        Err(personal(Refusal::Forbidden.into_response()))
    }
}

/// The analysis of `project`, or the guard that refuses it.
async fn analyse(
    db: &mut sqlx::PgConnection,
    state: &ProjectsState,
    project: &str,
) -> Result<Analysis, Response> {
    let fail = |e: sqlx::Error| internal(&e);
    let row = sqlx::query!(
        "select title, is_legacy from projects where id = $1 and is_active",
        project
    )
    .fetch_optional(&mut *db)
    .await
    .map_err(fail)?;
    let Some(row) = row else {
        return Err(personal(Refusal::NotFound.into_response()));
    };
    if state.default_project() == Some(project) {
        return Err(error(StatusCode::CONFLICT, "default_project"));
    }
    if !row.is_legacy {
        return Err(error(StatusCode::CONFLICT, "not_archived"));
    }
    let views = sqlx::query_scalar!(
        r#"select view_id as "id!" from views_current where project_id = $1 order by view_id"#,
        project
    )
    .fetch_all(&mut *db)
    .await
    .map_err(fail)?;
    let sources = sqlx::query!(
        r#"select source_id as "id!", data #> '{meta,text,title}' as title
           from sources_current where project_id = $1 order by source_id"#,
        project
    )
    .fetch_all(&mut *db)
    .await
    .map_err(fail)?;
    let themes = sqlx::query_scalar!(
        "select id from themes where project_id = $1 order by id",
        project
    )
    .fetch_all(&mut *db)
    .await
    .map_err(fail)?;
    let ids: Vec<String> = sources.iter().map(|s| s.id.clone()).collect();
    let used_views = sqlx::query!(
        r#"select view_id as "view_id!", project_id as "project_id!",
                  data #>> '{source,layerInfo,name}' as "source_id!"
           from views_current
           where project_id <> $1 and data #>> '{source,layerInfo,name}' = any ($2)
           order by view_id"#,
        project,
        &ids
    )
    .fetch_all(&mut *db)
    .await
    .map_err(fail)?;
    let used_joins = sqlx::query!(
        r#"select distinct s.source_id as "join_id!", s.project_id as "project_id!", used.id as "source_id!"
           from sources_current s,
                lateral (select data #>> '{join,base,id_source}' as id
                         union all
                         select j ->> 'id_source'
                         from jsonb_array_elements(
                             case when jsonb_typeof(data #> '{join,joins}') = 'array'
                                  then data #> '{join,joins}' else '[]'::jsonb end) j) used
           where s.type = 'join' and s.project_id <> $1 and used.id = any ($2)
           order by 1, 3"#,
        project,
        &ids
    )
    .fetch_all(&mut *db)
    .await
    .map_err(fail)?;
    let mut used_elsewhere: Vec<Value> = used_views
        .into_iter()
        .map(|v| json!({ "viewId": v.view_id, "projectId": v.project_id, "sourceId": v.source_id }))
        .collect();
    used_elsewhere.extend(used_joins.into_iter().map(
        |j| json!({ "joinId": j.join_id, "projectId": j.project_id, "sourceId": j.source_id }),
    ));
    Ok(Analysis {
        project_id: project.to_owned(),
        title: row.title,
        views: views.into_iter().map(|id| json!({ "id": id })).collect(),
        sources: sources
            .into_iter()
            .map(|s| json!({ "id": s.id, "title": s.title.unwrap_or_else(|| json!({})) }))
            .collect(),
        themes: themes.into_iter().map(|id| json!({ "id": id })).collect(),
        used_elsewhere,
    })
}

/// `GET /projects/{id}/deletion`: root and creators.
pub(crate) async fn analysis(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if let Err(res) = creator(&state, &headers).await {
        return res;
    }
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let mut conn = match auth.db().acquire().await {
        Ok(c) => c,
        Err(e) => return internal(&e),
    };
    match analyse(&mut conn, &state, &id).await {
        Ok(a) => personal(Json(a).into_response()),
        Err(res) => res,
    }
}

/// `DELETE /projects/{id}` `{confirm}`: root and creators; 204.
pub(crate) async fn delete(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Result<Json<DeleteBody>, JsonRejection>,
) -> Response {
    if let Err(res) = creator(&state, &headers).await {
        return res;
    }
    let Ok(Json(DeleteBody { confirm })) = body else {
        return error(StatusCode::BAD_REQUEST, "bad_request");
    };
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let fail = |e: sqlx::Error| internal(&e);
    let mut tx = match auth.db().begin().await {
        Ok(t) => t,
        Err(e) => return fail(e),
    };
    // The same lock as member changes and invitations of the project.
    if let Err(e) = sqlx::query!(
        "select pg_advisory_xact_lock(hashtext('mapx.members.' || $1))",
        id
    )
    .execute(&mut *tx)
    .await
    {
        return fail(e);
    }
    let analysis = match analyse(&mut tx, &state, &id).await {
        Ok(a) => a,
        Err(res) => return res,
    };
    let title = analysis
        .title
        .get("en")
        .and_then(Value::as_str)
        .unwrap_or(&id)
        .trim();
    if confirm.trim() != title {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "confirm_mismatch");
    }
    if !analysis.used_elsewhere.is_empty() {
        return error(StatusCode::CONFLICT, "in_use");
    }
    let views: Vec<String> = analysis
        .views
        .iter()
        .filter_map(|v| v["id"].as_str().map(str::to_owned))
        .collect();
    let sources: Vec<String> = analysis
        .sources
        .iter()
        .filter_map(|s| s["id"].as_str().map(str::to_owned))
        .collect();
    let steps = async {
        sqlx::query!("delete from views where id = any ($1)", &views)
            .execute(&mut *tx)
            .await?;
        for source in &sources {
            sqlx::query!("select mapx_drop_layer($1)", source)
                .execute(&mut *tx)
                .await?;
        }
        sqlx::query!("delete from sources where id = any ($1)", &sources)
            .execute(&mut *tx)
            .await?;
        sqlx::query!("delete from themes where project_id = $1", id)
            .execute(&mut *tx)
            .await?;
        sqlx::query!("delete from projects where id = $1", id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await
    };
    match steps.await {
        Ok(()) => {
            tracing::info!(project = %id, views = views.len(), sources = sources.len(), "project deleted");
            personal(StatusCode::NO_CONTENT.into_response())
        }
        Err(e) => fail(e),
    }
}
