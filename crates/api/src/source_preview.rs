// SPDX-License-Identifier: GPL-3.0-or-later
//! The preview of a source, for the thumbnail of the source picker (legacy:
//! the preview of the source browser).
//!
//! `GET /projects/{id}/sources/{source}/preview`: `{type, extent, cols, rows,
//! cells, sampled}`. A layer: where its features are, as counts on a grid
//! over its box (`mapx_source_coverage`: a sample of a large layer, so the
//! cost stays bounded). A hosted file: the box read from its header at
//! upload. `extent` is null and `cells` empty when there is nothing to draw
//! (a table, an external source, an empty layer). For who may pick the
//! source: its readers and its editors (`mapx_sources_matched`); 404
//! otherwise.
use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::authz::{self, Refusal, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::source_search::Caller;
use crate::view_source::source_id_ok;

/// Cells on the longer side of the grid.
const CELLS: i32 = 16;

/// The box of a hosted file (`meta.spatial.bbox`), when it is one.
fn stored_extent(bbox: Option<&Value>) -> Value {
    let side = |name: &str| bbox.and_then(|b| b[name].as_f64());
    match (
        side("lng_min"),
        side("lat_min"),
        side("lng_max"),
        side("lat_max"),
    ) {
        (Some(w), Some(s), Some(e), Some(n)) => json!([w, s, e, n]),
        _ => Value::Null,
    }
}

/// The preview of `source` in `project`; None: not a source the caller may pick.
async fn read(db: &PgPool, project: &str, c: &Caller, source: &str) -> sqlx::Result<Option<Value>> {
    let found = sqlx::query!(
        r#"select m.type as "type!",
                  case when m.type in ('vector', 'join')
                       then mapx_source_coverage(m.source_id, $7) end as coverage,
                  (select s.data #> '{meta,spatial,bbox}' from sources_current s
                   where s.source_id = m.source_id and s.project_id = $1) as bbox
           from (
               select r.source_id, r.type
               from mapx_sources_matched($1, $2, $3, $4, $5, false, '{}', '', 'en') r
               where r.source_id = $6
               union
               select e.source_id, e.type
               from mapx_sources_matched($1, $2, $3, $4, $5, true, '{}', '', 'en') e
               where e.source_id = $6
           ) m"#,
        project,
        c.user,
        &c.read_groups,
        &c.edit_groups,
        c.admin,
        source,
        CELLS,
    )
    .fetch_optional(db)
    .await?;
    Ok(found.map(|f| {
        let hosted = matches!(f.r#type.as_str(), "pmtiles" | "cog");
        match f.coverage {
            Some(mut coverage) => {
                coverage["type"] = json!(f.r#type);
                if coverage["cells"].is_null() {
                    coverage["cells"] = json!([]);
                }
                coverage
            }
            None => json!({
                "type": f.r#type,
                "extent": if hosted { stored_extent(f.bbox.as_ref()) } else { Value::Null },
                "cols": 1,
                "rows": 1,
                "cells": [],
                "sampled": false,
            }),
        }
    }))
}

/// `GET /projects/{id}/sources/{source}/preview` (see the module).
pub(crate) async fn handler(
    State(state): State<ProjectsState>,
    Path((project, source)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    let role = match authz::project_role(auth.db(), user.as_ref(), &project).await {
        Ok(r) => r,
        Err(e) => return internal(&e),
    };
    let role = match authz::require(user.as_ref(), role, Role::Member) {
        Ok(r) => r,
        Err(r) => return personal(r.into_response()),
    };
    let Some(user) = user else {
        return personal(Refusal::SignInRequired.into_response());
    };
    let missing =
        || personal((StatusCode::NOT_FOUND, Json(json!({ "error": "not_found" }))).into_response());
    if !source_id_ok(&source) {
        return missing();
    }
    let caller = Caller::new(user.id, user.is_root, role);
    match read(auth.db(), &project, &caller, &source).await {
        Ok(Some(found)) => personal(Json(found).into_response()),
        Ok(None) => missing(),
        Err(e) => internal(&e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stored_extents() {
        let bbox = json!({ "lng_min": -10, "lat_min": -5.5, "lng_max": 10, "lat_max": 5 });
        assert_eq!(stored_extent(Some(&bbox)), json!([-10.0, -5.5, 10.0, 5.0]));
        assert_eq!(
            stored_extent(Some(&json!({ "lng_min": "west" }))),
            Value::Null
        );
        assert_eq!(stored_extent(None), Value::Null);
    }
}
