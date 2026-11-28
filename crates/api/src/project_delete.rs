// SPDX-License-Identifier: GPL-3.0-or-later
//! Project deletion (docs/projects.md, "Deletion"), from the legacy staged
//! deletion (`api/modules/project/delete/`): root and the project creators
//! who can see the project delete it when it is archived, active and not the
//! default one. The analysis lists what goes with it and what blocks it; the
//! deletion needs the English title (else the id) typed again and runs in
//! one transaction, the project row locked: the project's views, its sources
//! and their data tables, its themes, then the project (members, contacts,
//! invitations and external references follow by cascade).
//!
//! Unlike legacy, nothing of another project is ever removed. The deletion
//! is blocked (409 `in_use`) while:
//! - a view or join source of another project (or of none), in any version,
//!   uses a source of the project (`view` / `join`);
//! - a view or source of the project has a version owned by another project
//!   (`version`): deleting it would erase that history;
//! - another project uses a theme of the project as its default (`theme`).

use axum::Json;
use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::auth::store::User;
use crate::authz::{self, Refusal};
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
    /// The text to type: the English title, else the id.
    confirm: String,
    views: Vec<Value>,
    sources: Vec<Value>,
    themes: Vec<Value>,
    /// Other projects showing a view of this one (`data.projects`): it leaves them.
    shared_with: Vec<Value>,
    /// `{kind, id, projectId, sourceId?}`: what blocks the deletion.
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

/// The analysis of `project` for `user`, or the guard that refuses it.
/// `lock`: take the project row for the transaction (the deletion).
async fn analyse(
    db: &mut sqlx::PgConnection,
    state: &ProjectsState,
    user: &User,
    project: &str,
    lock: bool,
) -> Result<Analysis, Response> {
    let fail = |e: sqlx::Error| internal(&e);
    // A project the caller may not see does not exist for them.
    let role = authz::project_role(&mut *db, Some(user), project)
        .await
        .map_err(fail)?;
    if role.is_none() {
        return Err(personal(Refusal::NotFound.into_response()));
    }
    let row = if lock {
        sqlx::query!(
            "select title, is_legacy from projects where id = $1 and is_active for update",
            project
        )
        .fetch_optional(&mut *db)
        .await
        .map_err(fail)?
        .map(|r| (r.title, r.is_legacy))
    } else {
        sqlx::query!(
            "select title, is_legacy from projects where id = $1 and is_active",
            project
        )
        .fetch_optional(&mut *db)
        .await
        .map_err(fail)?
        .map(|r| (r.title, r.is_legacy))
    };
    let Some((title, archived)) = row else {
        return Err(personal(Refusal::NotFound.into_response()));
    };
    if state.default_project() == Some(project) {
        return Err(error(StatusCode::CONFLICT, "default_project"));
    }
    if !archived {
        return Err(error(StatusCode::CONFLICT, "not_archived"));
    }
    let confirm = title
        .get("en")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .unwrap_or(project)
        .to_owned();
    let content = content(db, project).await.map_err(fail)?;
    let used_elsewhere = blockers(db, project, &content.sources)
        .await
        .map_err(fail)?;
    Ok(Analysis {
        project_id: project.to_owned(),
        title,
        confirm,
        views: content.views.iter().map(|id| json!({ "id": id })).collect(),
        sources: content
            .sources
            .iter()
            .zip(content.source_titles)
            .map(|(id, title)| json!({ "id": id, "title": title }))
            .collect(),
        themes: content
            .themes
            .iter()
            .map(|id| json!({ "id": id }))
            .collect(),
        shared_with: content.shared_with,
        used_elsewhere,
    })
}

struct Content {
    views: Vec<String>,
    sources: Vec<String>,
    source_titles: Vec<Value>,
    themes: Vec<String>,
    shared_with: Vec<Value>,
}

/// The views, sources and themes of `project` (current versions).
async fn content(db: &mut sqlx::PgConnection, project: &str) -> sqlx::Result<Content> {
    let views = sqlx::query_scalar!(
        r#"select view_id as "id!" from views_current where project_id = $1 order by view_id"#,
        project
    )
    .fetch_all(&mut *db)
    .await?;
    let sources = sqlx::query!(
        r#"select source_id as "id!", coalesce(data #> '{meta,text,title}', '{}') as "title!"
           from sources_current where project_id = $1 order by source_id"#,
        project
    )
    .fetch_all(&mut *db)
    .await?;
    let themes = sqlx::query_scalar!(
        "select id from themes where project_id = $1 order by id",
        project
    )
    .fetch_all(&mut *db)
    .await?;
    let shared = sqlx::query!(
        r#"select v.view_id as "view_id!", p.value as "project_id!"
           from views_current v, jsonb_array_elements_text(
               case when jsonb_typeof(v.data -> 'projects') = 'array' then v.data -> 'projects'
                    else '[]'::jsonb end) p
           where v.project_id = $1 and p.value <> $1
           order by 1, 2"#,
        project
    )
    .fetch_all(&mut *db)
    .await?;
    Ok(Content {
        views,
        sources: sources.iter().map(|s| s.id.clone()).collect(),
        source_titles: sources.into_iter().map(|s| s.title).collect(),
        themes,
        shared_with: shared
            .into_iter()
            .map(|s| json!({ "viewId": s.view_id, "projectId": s.project_id }))
            .collect(),
    })
}

/// What blocks the deletion of `project` (see the module comment).
async fn blockers(
    db: &mut sqlx::PgConnection,
    project: &str,
    sources: &[String],
) -> sqlx::Result<Vec<Value>> {
    let ids: Vec<String> = sources.to_vec();
    // Views of others (or of none), any version, drawing a source of the project.
    let views = sqlx::query!(
        r#"select distinct view_id as "id!", project_id,
                  data #>> '{source,layerInfo,name}' as "source_id!"
           from view_versions
           where project_id is distinct from $1
             and data #>> '{source,layerInfo,name}' = any ($2)
           order by 1"#,
        project,
        &ids
    )
    .fetch_all(&mut *db)
    .await?;
    // Join sources of others, any version, joining a source of the project.
    let joins = sqlx::query!(
        r#"select distinct s.source_id as "id!", s.project_id, used.id as "source_id!"
           from source_versions s,
                lateral (select s.data #>> '{join,base,id_source}' as id
                         union all
                         select j ->> 'id_source'
                         from jsonb_array_elements(
                             case when jsonb_typeof(s.data #> '{join,joins}') = 'array'
                                  then s.data #> '{join,joins}' else '[]'::jsonb end) j) used
           where s.type = 'join' and s.project_id is distinct from $1 and used.id = any ($2)
           order by 1, 3"#,
        project,
        &ids
    )
    .fetch_all(&mut *db)
    .await?;
    // Views and sources of the project with a version owned elsewhere.
    let versions = sqlx::query!(
        r#"select distinct v.view_id as "id!", v.project_id
           from view_versions v
           where v.view_id in (select view_id from views_current where project_id = $1)
             and v.project_id is distinct from $1
           union
           select distinct s.source_id, s.project_id
           from source_versions s
           where s.source_id in (select source_id from sources_current where project_id = $1)
             and s.project_id is distinct from $1
           order by 1"#,
        project
    )
    .fetch_all(&mut *db)
    .await?;
    // Themes of the project that other projects open with.
    let themes = sqlx::query!(
        r#"select t.id as "id!", p.id as "project_id!"
           from themes t join projects p on p.theme_ref = t.id
           where t.project_id = $1 and p.id <> $1
           order by 1, 2"#,
        project
    )
    .fetch_all(&mut *db)
    .await?;
    let mut out: Vec<Value> = views
        .into_iter()
        .map(|v| json!({ "kind": "view", "id": v.id, "projectId": v.project_id, "sourceId": v.source_id }))
        .collect();
    out.extend(joins.into_iter().map(
        |j| json!({ "kind": "join", "id": j.id, "projectId": j.project_id, "sourceId": j.source_id }),
    ));
    out.extend(
        versions
            .into_iter()
            .map(|v| json!({ "kind": "version", "id": v.id, "projectId": v.project_id })),
    );
    out.extend(
        themes
            .into_iter()
            .map(|t| json!({ "kind": "theme", "id": t.id, "projectId": t.project_id })),
    );
    Ok(out)
}

/// `GET /projects/{id}/deletion`: root and creators who see the project.
pub(crate) async fn analysis(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let user = match creator(&state, &headers).await {
        Ok(u) => u,
        Err(res) => return res,
    };
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let mut conn = match auth.db().acquire().await {
        Ok(c) => c,
        Err(e) => return internal(&e),
    };
    match analyse(&mut conn, &state, &user, &id, false).await {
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
    let user = match creator(&state, &headers).await {
        Ok(u) => u,
        Err(res) => return res,
    };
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
    // The same lock as member changes and invitations of the project; the
    // project row itself is locked by the analysis (settings saves wait).
    if let Err(e) = sqlx::query!(
        "select pg_advisory_xact_lock(hashtext('mapx.members.' || $1))",
        id
    )
    .execute(&mut *tx)
    .await
    {
        return fail(e);
    }
    // Each refusal ends the transaction first: the project row lock never
    // outlives the answer.
    let analysis = match analyse(&mut tx, &state, &user, &id, true).await {
        Ok(a) => a,
        Err(res) => {
            let _ = tx.rollback().await;
            return res;
        }
    };
    if confirm.trim() != analysis.confirm {
        let _ = tx.rollback().await;
        return error(StatusCode::UNPROCESSABLE_ENTITY, "confirm_mismatch");
    }
    if !analysis.used_elsewhere.is_empty() {
        let _ = tx.rollback().await;
        return error(StatusCode::CONFLICT, "in_use");
    }
    let ids = |items: &[Value]| -> Vec<String> {
        items
            .iter()
            .filter_map(|v| v["id"].as_str().map(str::to_owned))
            .collect()
    };
    let (views, sources) = (ids(&analysis.views), ids(&analysis.sources));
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
