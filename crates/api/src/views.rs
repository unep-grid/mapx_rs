// SPDX-License-Identifier: GPL-3.0-or-later
//! Views of a project (docs/views.md, "API"): the current version of every
//! view shown in the project that the caller may read. A view is shown in a
//! project when it belongs to it, lists it in `data.projects`, or is one of
//! its external views. The caller reads it when one of these holds, as in
//! legacy MapX (`getViewsByProject.sql`):
//!
//! - it is public (`readers` holds `public`);
//! - the caller edited it, or is granted read or edit on it by id;
//! - the caller's role in the project is in its `readers` (members,
//!   publishers, admins; a higher role includes the lower ones);
//! - the caller is a publisher (or admin) and `editor_groups` holds
//!   `publishers`, or an admin and it holds `admins`.
//!
//! Root reads as an admin of every project.
//!
//! Each view also says whether the caller edits it (`editable`, legacy
//! `_edit`): it is granted edit on it by id, or is a publisher of the
//! project and its editor, or `editor_groups` holds `publishers`, or holds
//! `admins` and the caller is an admin. A public vector, raster or custom
//! code view carries the check of its source metadata (`metadataCheck`,
//! module `metadata_check`); others carry `null`.

use axum::Json;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::authz::{self, Role};
use crate::metadata_check::{self, Check};
use crate::projects::{ProjectsState, internal, personal, unavailable};

/// One row of `views_current` as JSON (docs/schema.md, "View shape"):
/// bigint columns as decimal strings.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ViewRow {
    pub id: String,
    pub version_id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub project_id: Option<String>,
    pub editor_id: Option<String>,
    /// ISO 8601.
    pub modified_at: Option<String>,
    pub readers: Vec<String>,
    pub editor_groups: Vec<String>,
    pub data: Value,
    pub editable: bool,
    pub metadata_check: Option<Check>,
}

/// The views of `project` that a caller with `role` (and id `user`) reads.
pub(crate) async fn readable(
    db: &PgPool,
    project: &str,
    user: Option<i64>,
    role: Role,
    only: Option<&str>,
) -> sqlx::Result<Vec<ViewRow>> {
    let rows = sqlx::query!(
        r#"select v.view_id as "id!", v.id as "version_id!", v.type as "kind!",
                  v.project_id, v.editor_id,
                  to_json(v.modified_at) #>> '{}' as modified_at,
                  v.readers::text[] as "readers!", v.editor_groups::text[] as "editor_groups!",
                  v.data #- '{attribute,table}' as "data!",
                  coalesce(($2::bigint is not null and exists (select 1 from view_version_editors e
                                                     where e.version_id = v.id and e.user_id = $2))
                   or ($4 and (v.editor_id = $2 or 'publishers' = any (v.editor_groups)
                               or ($5 and 'admins' = any (v.editor_groups)))), false) as "editable!",
                  'public' = any (v.readers) and v.type in ('vt', 'rt', 'cc') as "checked!",
                  -- the metadata of its source: the layer of a vector view, else metadataId
                  (select s.data -> 'meta' from sources_current s
                    where 'public' = any (v.readers)
                      and s.source_id = case when v.type = 'vt' then v.data #>> '{source,layerInfo,name}'
                                             else v.data #>> '{source,metadataId}' end) as meta
           from views_current v
           where (v.project_id = $1
                  -- an array holding the id (as legacy; not an object key)
                  or v.data -> 'projects' @> jsonb_build_array($1::text)
                  or exists (select 1 from project_external_views e
                             where e.project_id = $1 and e.view_id = v.view_id))
             and ('public' = any (v.readers)
                  or ($2::bigint is not null and (
                      v.editor_id = $2
                      or exists (select 1 from view_version_readers r
                                 where r.version_id = v.id and r.user_id = $2)
                      or exists (select 1 from view_version_editors e
                                 where e.version_id = v.id and e.user_id = $2)))
                  or ($3 and 'members' = any (v.readers))
                  or ($4 and ('publishers' = any (v.readers) or 'publishers' = any (v.editor_groups)))
                  or ($5 and ('admins' = any (v.readers) or 'admins' = any (v.editor_groups))))
             and ($6::text is null or v.view_id = $6)
           order by v.view_id"#,
        project,
        user,
        role >= Role::Member,
        role >= Role::Publisher,
        role >= Role::Admin,
        only,
    )
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| ViewRow {
            id: r.id,
            version_id: r.version_id.to_string(),
            kind: r.kind,
            project_id: r.project_id,
            editor_id: r.editor_id.map(|id| id.to_string()),
            modified_at: r.modified_at,
            readers: r.readers,
            editor_groups: r.editor_groups,
            metadata_check: r.checked.then(|| {
                let attribute = r.data["attribute"]["name"].as_str();
                metadata_check::check(r.meta.as_ref().unwrap_or(&Value::Null), attribute)
            }),
            editable: r.editable,
            data: r.data,
        })
        .collect())
}

/// `{views: [...]}`, or 404 when the project is not visible to the caller.
pub(crate) async fn list(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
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
    let role = match authz::require(user.as_ref(), role, Role::Guest) {
        Ok(role) => role,
        Err(refusal) => return personal(refusal.into_response()),
    };
    match readable(auth.db(), &id, user.as_ref().map(|u| u.id), role, None).await {
        Ok(views) => personal(Json(json!({ "views": views })).into_response()),
        Err(e) => internal(&e),
    }
}
