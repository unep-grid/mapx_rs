// SPDX-License-Identifier: GPL-3.0-or-later
//! Metadata of a view (docs/views.md, "Metadata"), legacy `getViewMetadata`
//! and `getViewSourceMetadata`: `GET /projects/{p}/views/{v}/metadata`.
//!
//! `{view, sources}`: the view's own record (title, abstract, type, first
//! and last dates, its project and the projects it is shown in, its reader
//! and editor groups, the metadata link of a raster), and the metadata
//! documents of its source (`mapx_view_source_docs`: a join adds its base and
//! joined sources). Projects are named only when the caller may see them:
//! a private project's title is not given away by a view shown elsewhere.
//! Legacy also listed editors and their e-mails; not here (personal data).

use axum::Json;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use crate::authz;
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::tiles::readable_view;

pub(crate) async fn metadata(
    State(state): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let row = match readable_view(auth, &headers, &project, &view).await {
        Ok(r) => r,
        Err(res) => return res,
    };
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    let found = sqlx::query!(
        r#"select (select to_json(min(v.modified_at)) #>> '{}' from view_versions v where v.view_id = $1) as created,
                  (select coalesce(jsonb_agg(e.project_id), '[]') from project_external_views e where e.view_id = $1) as "external!",
                  mapx_view_source_docs($2, $3) as "sources!""#,
        row.id,
        row.kind,
        row.data,
    )
    .fetch_one(auth.db())
    .await;
    let found = match found {
        Ok(f) => f,
        Err(e) => return internal(&e),
    };
    // The view's project, the projects of `data.projects` and those listing it as external.
    let mut ids: Vec<String> = row.project_id.iter().cloned().collect();
    // `data.projects`: an array, or one id (legacy accepted both).
    let one = row.data["projects"]
        .as_str()
        .map(|p| Value::String(p.to_owned()));
    let listed = row.data["projects"]
        .as_array()
        .into_iter()
        .flatten()
        .chain(one.iter());
    for id in listed
        .chain(found.external.as_array().into_iter().flatten())
        .filter_map(Value::as_str)
    {
        if !ids.iter().any(|x| x == id) {
            ids.push(id.to_owned());
        }
    }
    let mut projects = Vec::new();
    for id in ids {
        let role = match authz::project_role(auth.db(), user.as_ref(), &id).await {
            Ok(r) => r,
            Err(e) => return internal(&e),
        };
        if role.is_none() {
            continue;
        }
        let title = match sqlx::query_scalar!("select title from projects where id = $1", id)
            .fetch_optional(auth.db())
            .await
        {
            Ok(t) => t.unwrap_or(Value::Null),
            Err(e) => return internal(&e),
        };
        projects.push(json!({ "id": id, "title": title }));
    }
    let own = row.project_id.as_deref();
    let body = json!({
        "view": {
            "id": row.id,
            "type": row.kind,
            "title": row.data["title"],
            "abstract": row.data["abstract"],
            "createdAt": found.created,
            "modifiedAt": row.modified_at,
            // Named when visible to the caller (it is in `projects`).
            "project": own.filter(|p| projects.iter().any(|x| x["id"] == *p)),
            "projects": projects,
            "readers": row.readers,
            "editorGroups": row.editor_groups,
            "metadataUrl": row.data["source"]["urlMetadata"].as_str(),
        },
        "sources": found.sources,
    });
    personal(Json(body).into_response())
}
