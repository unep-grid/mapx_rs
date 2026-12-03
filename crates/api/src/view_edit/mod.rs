// SPDX-License-Identifier: GPL-3.0-or-later
//! Saving a view (docs/views.md, "Editing a view"): `PUT
//! /projects/{project}/views/{view}` writes the General section (legacy
//! `view_edit.R`, "edit config"): title, abstract, projects, reader groups,
//! editor groups and editors by id, as a new version of the view.
//!
//! - Only an editor of the view (`editable` of `views::readable`), in its
//!   own project, saves it: the other projects that show it read it.
//! - The body names the version it was made from (`versionId`); another
//!   version saved since gives 409 `stale` (legacy only warned).
//! - The rest of the document is kept as stored: keys this section does not
//!   own pass through untouched, as do stored title and abstract entries
//!   that are not texts; readers granted by id are copied, editors already
//!   granted stay even when they left the project.
//! - Roles are read before the write, as for every route: a role changed
//!   in that moment applies to the next request.
//! - The caller becomes the version's editor and is among its editors by id,
//!   as legacy.
//!
//! Layout: `form` (what the editor reads, picker searches), `general` (the
//! General section), `sections` (the sections of each view type: a new type
//! adds its section there), `write` (the versioned write); this module holds
//! the route of the save and the editing check.

mod form;
mod general;
mod hosted;
mod raster_style;
mod sections;
mod write;
mod zartigl;

pub(crate) use form::{form, search_members, search_projects, search_sources, source_info};

use general::{EDITOR_GROUPS, General, READER_GROUPS, id, validate};
use sections::{Checked, code_choice, raster_choice, style_choice, vector_set};
use write::{Changes, Written, data_patch, write};

use std::collections::BTreeSet;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use crate::auth::Auth;
use crate::auth::store::User;
use crate::authz::{self, Refusal, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::views::ViewRow;

/// The fields of the General section.
const GENERAL_KEYS: [&str; 6] = [
    "title",
    "abstract",
    "projects",
    "readers",
    "editorGroups",
    "editors",
];
/// The other sections, saved alone or with it.
const SECTION_KEYS: [&str; 6] = ["source", "raster", "code", "style", "hosted", "zartigl"];

fn refuse(status: StatusCode, code: &str) -> Response {
    personal((status, Json(json!({ "error": code }))).into_response())
}

/// A view the caller edits in its own project.
pub(crate) struct Editing {
    pub user: User,
    /// The caller's role in the view's project (the sources it reads).
    pub role: Role,
    pub view: ViewRow,
}

/// The view as its editor reads it, or the refusal: 401 signed out, 404
/// not readable there (as for a project the caller may not see), 403 read
/// but not edited there. A view is edited in its own project only: the
/// other projects that show it read it (legacy).
pub(crate) async fn editing(
    auth: &Auth,
    headers: &HeaderMap,
    project: &str,
    view: &str,
    light: bool,
) -> Result<Editing, Response> {
    let db = auth.db();
    let user = auth.user(headers).await.map_err(|e| internal(&e))?;
    let role = authz::project_role(db, user.as_ref(), project)
        .await
        .map_err(|e| internal(&e))?;
    let role = authz::require(user.as_ref(), role, Role::Guest)
        .map_err(|refusal| personal(refusal.into_response()))?;
    let Some(user) = user else {
        return Err(personal(Refusal::SignInRequired.into_response()));
    };
    let row = crate::views::readable(db, project, Some(user.id), role, Some(view), light)
        .await
        .map_err(|e| internal(&e))?
        .pop()
        .ok_or_else(|| personal(Refusal::NotFound.into_response()))?;
    if !row.editable || row.project_id.as_deref() != Some(project) {
        return Err(personal(Refusal::Forbidden.into_response()));
    }
    Ok(Editing {
        user,
        role,
        view: row,
    })
}

/// `PUT /projects/{project}/views/{view}`: `{versionId, title, abstract,
/// projects, readers, editorGroups, editors}` → `{versionId}`, the saved
/// version.
pub(crate) async fn save(
    State(st): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let Some(auth) = st.auth() else {
        return unavailable();
    };
    let db = auth.db();
    let Editing {
        user,
        role,
        view: current,
    } = match editing(auth, &headers, &project, &view, false).await {
        Ok(e) => e,
        Err(refusal) => return refusal,
    };
    let Some(version_id) = id(&body["versionId"]) else {
        return refuse(StatusCode::BAD_REQUEST, "bad_version");
    };
    // The General section is sent whole, or not at all (a window of another
    // section, the code, leaves it out: kept as stored); any of its fields
    // asks for all of them, so no change is ever dropped silently.
    let general = if GENERAL_KEYS.iter().all(|k| body[*k].is_null()) {
        None
    } else {
        match validate(&body) {
            Ok(g) => Some(g),
            Err(code) => return refuse(StatusCode::BAD_REQUEST, code),
        }
    };
    if general.is_none() && SECTION_KEYS.iter().all(|k| body[*k].is_null()) {
        return refuse(StatusCode::BAD_REQUEST, "nothing_to_save");
    }
    // Projects: those already listed stay; a new one needs the caller to
    // publish there (legacy: the caller's publisher projects).
    let listed: BTreeSet<&str> = current.data["projects"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    for p in general.iter().flat_map(|g| &g.projects) {
        if listed.contains(p.as_str()) {
            continue;
        }
        match authz::project_role(db, Some(&user), p).await {
            Ok(Some(r)) if r >= Role::Publisher => {}
            Ok(_) => return refuse(StatusCode::BAD_REQUEST, "bad_projects"),
            Err(e) => return internal(&e),
        }
    }
    let vector = match vector_set(db, &project, &user, role, &current, &body["source"]).await {
        Ok(v) => v,
        Err(Checked::Refused(code)) => return refuse(StatusCode::BAD_REQUEST, code),
        Err(Checked::Failed(e)) => return internal(&e),
    };
    let raster = match raster_choice(db, &project, &user, role, &current, &body["raster"]).await {
        Ok(r) => r,
        Err(Checked::Refused(code)) => return refuse(StatusCode::BAD_REQUEST, code),
        Err(Checked::Failed(e)) => return internal(&e),
    };
    let code = match code_choice(db, &project, &user, role, &current, &body["code"]).await {
        Ok(c) => c,
        Err(Checked::Refused(code)) => return refuse(StatusCode::BAD_REQUEST, code),
        Err(Checked::Failed(e)) => return internal(&e),
    };
    let hosted = match hosted::hosted_choice(db, &current, &body["hosted"]).await {
        Ok(h) => h,
        Err(Checked::Refused(code)) => return refuse(StatusCode::BAD_REQUEST, code),
        Err(Checked::Failed(e)) => return internal(&e),
    };
    let style = match style_choice(&current, &body["style"]) {
        Ok(s) => s,
        Err(code) => return refuse(StatusCode::BAD_REQUEST, code),
    };
    let zartigl = match zartigl::choice(&current, &body["zartigl"]) {
        Ok(z) => z,
        Err(code) => return refuse(StatusCode::BAD_REQUEST, code),
    };
    let changes = Changes {
        version_id,
        general: general.as_ref(),
        vector: vector.as_ref(),
        raster: raster.as_ref(),
        code: code.as_ref(),
        style: style.as_ref(),
        hosted: hosted.as_ref(),
        zartigl: zartigl.as_ref(),
    };
    match write(db, &view, &user, &changes).await {
        Ok(Written::Saved(id)) => {
            personal(Json(json!({ "versionId": id.to_string() })).into_response())
        }
        Ok(Written::Stale) => refuse(StatusCode::CONFLICT, "stale"),
        Ok(Written::BadEditors) => refuse(StatusCode::BAD_REQUEST, "bad_editors"),
        Ok(Written::BadMetadata) => refuse(StatusCode::BAD_REQUEST, "bad_metadata"),
        Err(e) => internal(&e),
    }
}

/// The General part of a stored view sent back unchanged, as the editor
/// sends it (`web/src/views/edit.ts`: the text entries that are strings, the
/// projects that are strings, the known groups), checked as a save checks
/// it, then applied as a save applies it: the document after the save. The
/// round trip of the fixture views (`crates/api/tests/view_roundtrip.rs`) asks
/// it to be the stored document, unchanged.
///
/// # Errors
///
/// The code a save would answer (`title_required` for a view without an
/// English title, as legacy).
pub fn general_round_trip(
    data: &Value,
    readers: &[String],
    editor_groups: &[String],
) -> Result<Value, &'static str> {
    let strings = |v: &Value| -> Value {
        Value::Object(
            v.as_object()
                .into_iter()
                .flatten()
                .filter(|(_, x)| x.is_string())
                .map(|(k, x)| (k.clone(), x.clone()))
                .collect(),
        )
    };
    let listed = |v: &Value| -> Value {
        json!(
            v.as_array()
                .into_iter()
                .flatten()
                .filter(|p| p.is_string())
                .collect::<Vec<_>>()
        )
    };
    let body = json!({
        "versionId": "1",
        "title": strings(&data["title"]),
        "abstract": strings(&data["abstract"]),
        "projects": listed(&data["projects"]),
        "readers": READER_GROUPS.iter().filter(|g| readers.iter().any(|r| r == *g)).collect::<Vec<_>>(),
        "editorGroups": EDITOR_GROUPS.iter().filter(|g| editor_groups.iter().any(|r| r == *g)).collect::<Vec<_>>(),
        "editors": [],
    });
    let g = validate(&body)?;
    let changes = Changes {
        version_id: g.version_id,
        general: Some(&g),
        vector: None,
        raster: None,
        code: None,
        style: None,
        hosted: None,
        zartigl: None,
    };
    let mut out = data.as_object().cloned().unwrap_or_default();
    out.extend(data_patch(data, &changes));
    Ok(Value::Object(out))
}
