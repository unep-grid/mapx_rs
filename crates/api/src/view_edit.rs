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

use std::collections::{BTreeMap, BTreeSet};

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Map, Value, json};

use crate::auth::Auth;
use crate::auth::store::User;
use crate::authz::{self, Refusal, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::view_raster::RasterChoice;
use crate::view_source::{SourceKind, SourceQuery, VectorSet};
use crate::views::ViewRow;

/// Legacy `validation.json`: `viewTitle` 1–300, `viewAbstract` up to 5000.
pub(crate) const TITLE_MAX: usize = 300;
pub(crate) const ABSTRACT_MAX: usize = 5000;
/// Legacy views are shown in many projects (153 in the light dump): a bound, not a rule.
const MAX_PROJECTS: usize = 5000;
const MAX_EDITORS: usize = 500;
const READER_GROUPS: [&str; 5] = ["self", "public", "members", "publishers", "admins"];
const EDITOR_GROUPS: [&str; 3] = ["self", "publishers", "admins"];

/// The General section as sent, checked.
#[derive(Debug, PartialEq)]
pub(crate) struct General {
    pub version_id: i64,
    pub title: Map<String, Value>,
    pub abstract_: Map<String, Value>,
    pub projects: Vec<String>,
    pub readers: Vec<String>,
    pub editor_groups: Vec<String>,
    pub editors: Vec<i64>,
}

/// A language tag as stored in legacy documents (`en`, `zh`, `pt-BR`).
fn tag_ok(tag: &str) -> bool {
    let mut parts = tag.split('-');
    let first = parts.next().unwrap_or("");
    (2..=3).contains(&first.len())
        && first.chars().all(|c| c.is_ascii_lowercase())
        && parts.all(|p| (1..=8).contains(&p.len()) && p.chars().all(|c| c.is_ascii_alphanumeric()))
}

/// Text by language, kept as written (blank entries too: legacy forms stored
/// one per language, and a document read unchanged saves back equal), each
/// at most `max` characters; `Err` on a bad tag, a non-string
/// or a text too long.
fn i18n(v: &Value, max: usize) -> Result<Map<String, Value>, &'static str> {
    let Some(obj) = v.as_object() else {
        return if v.is_null() {
            Ok(Map::new())
        } else {
            Err("bad_text")
        };
    };
    let mut out = Map::new();
    for (tag, text) in obj {
        let text = text.as_str().ok_or("bad_text")?;
        if !tag_ok(tag) {
            return Err("bad_language");
        }
        if text.chars().count() > max {
            return Err("too_long");
        }
        out.insert(tag.clone(), Value::String(text.to_owned()));
    }
    Ok(out)
}

/// A set of strings from `allowed`, in that order; `Err` on any other entry.
fn groups(v: &Value, allowed: &[&str]) -> Result<Vec<String>, &'static str> {
    let list = v.as_array().ok_or("bad_groups")?;
    let mut set = BTreeSet::new();
    for g in list {
        let g = g
            .as_str()
            .filter(|g| allowed.contains(g))
            .ok_or("bad_groups")?;
        set.insert(g);
    }
    Ok(allowed
        .iter()
        .filter(|g| set.contains(*g))
        .map(|g| (*g).to_owned())
        .collect())
}

/// An id sent as a decimal string or a number.
fn id(v: &Value) -> Option<i64> {
    v.as_i64()
        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
        .filter(|n| *n > 0)
}

pub(crate) fn validate(body: &Value) -> Result<General, &'static str> {
    let version_id = id(&body["versionId"]).ok_or("bad_version")?;
    let title = i18n(&body["title"], TITLE_MAX)?;
    if title
        .get("en")
        .and_then(Value::as_str)
        .is_none_or(|t| t.trim().is_empty())
    {
        return Err("title_required");
    }
    let abstract_ = i18n(&body["abstract"], ABSTRACT_MAX)?;
    let list = body["projects"].as_array().ok_or("bad_projects")?;
    // In the given order (the stored one), once each; refused at the bound.
    let mut projects: Vec<String> = Vec::new();
    let mut seen: BTreeSet<&str> = BTreeSet::new();
    for p in list {
        let p = p
            .as_str()
            .filter(|p| !p.is_empty() && p.len() <= 64)
            .ok_or("bad_projects")?;
        if seen.insert(p) {
            if seen.len() > MAX_PROJECTS {
                return Err("too_many");
            }
            projects.push(p.to_owned());
        }
    }
    if projects.len() > MAX_PROJECTS {
        return Err("too_many");
    }
    let list = body["editors"].as_array().ok_or("bad_editors")?;
    let mut editors = BTreeSet::new();
    for e in list {
        editors.insert(id(e).ok_or("bad_editors")?);
    }
    if editors.len() > MAX_EDITORS {
        return Err("too_many");
    }
    Ok(General {
        version_id,
        title,
        abstract_,
        projects,
        readers: groups(&body["readers"], &READER_GROUPS)?,
        editor_groups: groups(&body["editorGroups"], &EDITOR_GROUPS)?,
        editors: editors.into_iter().collect(),
    })
}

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
const SECTION_KEYS: [&str; 4] = ["source", "raster", "code", "style"];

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

/// Keys of `data` the editor's sections read; the rest stays on the server
/// (a story or a style can be large, and the save merges into the stored
/// document).
const FORM_KEYS: [&str; 8] = [
    "title",
    "abstract",
    "projects",
    "source",
    "attribute",
    "geometry",
    // The style of a vector view (its style window).
    "style",
    // The code of a custom code view (its code window).
    "methods",
];

fn form_view(row: &ViewRow) -> Value {
    let data: Map<String, Value> = FORM_KEYS
        .iter()
        .filter_map(|k| row.data.get(*k).map(|v| ((*k).to_owned(), v.clone())))
        .collect();
    json!({
        "id": row.id,
        "versionId": row.version_id,
        "type": row.kind,
        "projectId": row.project_id,
        "readers": row.readers,
        "editorGroups": row.editor_groups,
        "data": data,
    })
}

/// `GET /projects/{project}/views/{view}/edit`: what the editor needs:
/// `{view, editors, projects, sources}`. `view`: the stored view with the keys of
/// `data` the sections read. `editors`: `{id, email}` granted edit on the
/// current version, `email` null unless the caller publishes in the view's
/// project (legacy listed members to its editors; members who edit see ids).
/// `projects`: `{id, title}` of the projects the view lists, `title` empty
/// for those the caller does not see. `sources`: `{id, title}` of the layer
/// and mask a vector view uses. `pickSources`: the caller may choose
/// sources (publishers; legacy source picker). Other choices come from the searches
/// below: the lists can be long (hundreds of projects, thousands of users).
pub(crate) async fn form(
    State(st): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = st.auth() else {
        return unavailable();
    };
    let e = match editing(auth, &headers, &project, &view, false).await {
        Ok(e) => e,
        Err(refusal) => return refusal,
    };
    match form_lists(auth.db(), &e).await {
        Ok((editors, projects, sources)) => personal(
            Json(json!({
                "view": form_view(&e.view),
                "editors": editors,
                "projects": projects,
                "sources": sources,
                // Choosing sources (layer, mask, metadata) is for publishers.
                "pickSources": e.role >= Role::Publisher,
                // Writing custom code is for developers (legacy developer role).
                "writeCode": e.user.is_developer,
            }))
            .into_response(),
        ),
        Err(err) => internal(&err),
    }
}

/// The caller publishes in the view's own project (sees its members).
async fn sees_members(db: &sqlx::PgPool, e: &Editing) -> sqlx::Result<bool> {
    let own = e.view.project_id.as_deref().unwrap_or("");
    Ok(authz::project_role(db, Some(&e.user), own).await? >= Some(Role::Publisher))
}

async fn form_lists(db: &sqlx::PgPool, e: &Editing) -> sqlx::Result<(Value, Value, Value)> {
    let version: i64 = e.view.version_id.parse().unwrap_or(0);
    let named = sees_members(db, e).await?;
    let editors = sqlx::query_scalar!(
        r#"select coalesce(jsonb_agg(jsonb_build_object(
                     'id', g.user_id::text,
                     -- an address only of a current, visible member, as the search
                     'email', case when $2 and m.user_id is not null and not u.is_hidden
                                   then u.email::text end)
                   order by g.user_id), '[]') as "e!"
           from view_version_editors g join users u on u.id = g.user_id
           left join project_members m on m.project_id = $3 and m.user_id = g.user_id
           where g.version_id = $1"#,
        version,
        named,
        e.view.project_id.as_deref().unwrap_or(""),
    )
    .fetch_one(db)
    .await?;
    let listed: Vec<String> = e.view.data["projects"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|p| p.as_str().map(str::to_owned))
        .collect();
    let projects = sqlx::query_scalar!(
        r#"select coalesce(jsonb_agg(jsonb_build_object(
                     'id', p.id,
                     'title', case when $3 or p.is_public or m.user_id is not null
                                   then p.title else '{}'::jsonb end)
                   order by p.id), '[]') as "p!"
           from projects p
           left join project_members m on m.project_id = p.id and m.user_id = $1
           where p.id = any($2)"#,
        e.user.id,
        &listed,
        e.user.is_root,
    )
    .fetch_one(db)
    .await?;
    // The layer and mask in use, with their titles (the source picker shows them).
    let info = &e.view.data["source"]["layerInfo"];
    let used: Vec<String> = [&info["name"], &info["maskName"]]
        .into_iter()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect();
    // Titles only of those the caller may read (the others keep their id).
    let own = e.view.project_id.as_deref().unwrap_or("");
    let mut sources = crate::view_source::readable(
        db,
        own,
        e.user.id,
        e.role,
        SourceQuery {
            text: "",
            ids: Some(&used),
            limit: 2,
            kind: SourceKind::Vector,
        },
    )
    .await?;
    // The metadata source of a raster or custom code view.
    if let Some(meta) = e.view.data["source"]["metadataId"].as_str() {
        let ids = [meta.to_owned()];
        sources.extend(
            crate::view_source::readable(
                db,
                own,
                e.user.id,
                e.role,
                SourceQuery {
                    text: "",
                    ids: Some(&ids),
                    limit: 1,
                    kind: SourceKind::External,
                },
            )
            .await?,
        );
    }
    Ok((editors, projects, Value::Array(sources)))
}

/// Results of a picker search.
const SEARCH_LIMIT: i64 = 20;
const QUERY_MAX: usize = 100;

#[derive(serde::Deserialize)]
pub(crate) struct Search {
    #[serde(default)]
    q: String,
    /// Sources only: `vector` (default) or `external` (metadata of raster and custom code views).
    #[serde(default, rename = "type")]
    kind: Option<String>,
}

fn query_text(s: &Search) -> Option<String> {
    let q = s.q.trim();
    (q.chars().count() <= QUERY_MAX).then(|| q.to_lowercase())
}

/// `GET /projects/{project}/views/{view}/edit/projects?q=`: `{projects:
/// [{id, title}]}`, at most 20 active projects where the caller may show
/// the view (publishes there; root: any), its own project left out, whose
/// id or a title holds `q` (case-insensitive; empty: the first ones).
pub(crate) async fn search_projects(
    State(st): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    Query(search): Query<Search>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = st.auth() else {
        return unavailable();
    };
    let e = match editing(auth, &headers, &project, &view, true).await {
        Ok(e) => e,
        Err(refusal) => return refusal,
    };
    let Some(q) = query_text(&search) else {
        return refuse(StatusCode::BAD_REQUEST, "too_long");
    };
    let found = sqlx::query_scalar!(
        r#"select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title)), '[]') as "p!"
           from (select p.id, p.title
                 from projects p
                 where p.is_active and p.id <> $2
                   and ($3 or exists (select 1 from project_members m
                                      where m.project_id = p.id and m.user_id = $1
                                        and m.role in ('publisher', 'admin')))
                   and ($4 = '' or strpos(lower(p.id), $4) > 0
                        or exists (select 1 from jsonb_each_text(p.title) t
                                   where strpos(lower(t.value), $4) > 0))
                 order by coalesce(p.title ->> 'en', p.id), p.id
                 limit $5) x"#,
        e.user.id,
        e.view.project_id.as_deref().unwrap_or(""),
        e.user.is_root,
        q,
        SEARCH_LIMIT,
    )
    .fetch_one(auth.db())
    .await;
    match found {
        Ok(p) => personal(Json(json!({ "projects": p })).into_response()),
        Err(err) => internal(&err),
    }
}

/// `GET /projects/{project}/views/{view}/edit/members?q=`: `{members: [{id,
/// email}]}`, at most 20 members of the view's project whose address holds
/// `q`, for publishers and admins there (403 otherwise).
pub(crate) async fn search_members(
    State(st): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    Query(search): Query<Search>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = st.auth() else {
        return unavailable();
    };
    let e = match editing(auth, &headers, &project, &view, true).await {
        Ok(e) => e,
        Err(refusal) => return refusal,
    };
    let Some(q) = query_text(&search) else {
        return refuse(StatusCode::BAD_REQUEST, "too_long");
    };
    match sees_members(auth.db(), &e).await {
        Ok(true) => {}
        Ok(false) => return personal(Refusal::Forbidden.into_response()),
        Err(err) => return internal(&err),
    }
    let found = sqlx::query_scalar!(
        r#"select coalesce(jsonb_agg(jsonb_build_object('id', x.id::text, 'email', x.email)), '[]') as "m!"
           from (select u.id, u.email::text as email
                 from project_members m join users u on u.id = m.user_id
                 where m.project_id = $1 and not u.is_hidden
                   and ($2 = '' or strpos(lower(u.email::text), $2) > 0)
                 order by u.email
                 limit $3) x"#,
        e.view.project_id.as_deref().unwrap_or(""),
        q,
        SEARCH_LIMIT,
    )
    .fetch_one(auth.db())
    .await;
    match found {
        Ok(m) => personal(Json(json!({ "members": m })).into_response()),
        Err(err) => internal(&err),
    }
}

/// `GET /projects/{project}/views/{view}/edit/sources?q=&type=`: `{sources: [{id,
/// title}]}`, at most 20 sources the caller may pick for the view (module
/// `view_source`), whose id or a title holds `q`.
pub(crate) async fn search_sources(
    State(st): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    Query(search): Query<Search>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = st.auth() else {
        return unavailable();
    };
    let e = match editing(auth, &headers, &project, &view, true).await {
        Ok(e) => e,
        Err(refusal) => return refusal,
    };
    // Sources are for publishers to choose (legacy source picker).
    if e.role < Role::Publisher {
        return personal(Refusal::Forbidden.into_response());
    }
    let Some(q) = query_text(&search) else {
        return refuse(StatusCode::BAD_REQUEST, "too_long");
    };
    let kind = match search.kind.as_deref() {
        None | Some("vector") => SourceKind::Vector,
        Some("external") => SourceKind::External,
        Some(_) => return refuse(StatusCode::BAD_REQUEST, "bad_type"),
    };
    match crate::view_source::readable(
        auth.db(),
        &project,
        e.user.id,
        e.role,
        SourceQuery {
            text: &q,
            ids: None,
            limit: SEARCH_LIMIT,
            kind,
        },
    )
    .await
    {
        Ok(s) => personal(Json(json!({ "sources": s })).into_response()),
        Err(err) => internal(&err),
    }
}

/// `GET /projects/{project}/views/{view}/edit/sources/{source}`: `{id,
/// geometry: {kind, count} | null, attributes: [{name, type}]}` of a source
/// the caller may pick now (the view's own included); 404 otherwise.
pub(crate) async fn source_info(
    State(st): State<ProjectsState>,
    Path((project, view, source)): Path<(String, String, String)>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = st.auth() else {
        return unavailable();
    };
    let db = auth.db();
    let e = match editing(auth, &headers, &project, &view, false).await {
        Ok(e) => e,
        Err(refusal) => return refusal,
    };
    // Sources are for publishers to choose (legacy source picker).
    if e.role < Role::Publisher {
        return personal(Refusal::Forbidden.into_response());
    }
    // Only a source the caller may pick now, even one the view uses.
    let ids = [source.clone()];
    match crate::view_source::readable(
        db,
        &project,
        e.user.id,
        e.role,
        SourceQuery {
            text: "",
            ids: Some(&ids),
            limit: 1,
            kind: SourceKind::Vector,
        },
    )
    .await
    {
        Ok(found) if !found.is_empty() => {}
        Ok(_) => return personal(Refusal::NotFound.into_response()),
        Err(err) => return internal(&err),
    }
    match crate::view_source::info(db, &source).await {
        Ok(Some(mut v)) => {
            v["id"] = json!(source);
            personal(Json(v).into_response())
        }
        Ok(None) => personal(Refusal::NotFound.into_response()),
        Err(err) => internal(&err),
    }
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
    let style = match style_choice(&current, &body["style"]) {
        Ok(s) => s,
        Err(code) => return refuse(StatusCode::BAD_REQUEST, code),
    };
    let changes = Changes {
        version_id,
        general: general.as_ref(),
        vector: vector.as_ref(),
        raster: raster.as_ref(),
        code: code.as_ref(),
        style: style.as_ref(),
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

enum Written {
    Saved(i64),
    Stale,
    BadEditors,
    /// The new metadata source went meanwhile (deleted with its last view).
    BadMetadata,
}

enum Checked {
    Refused(&'static str),
    Failed(sqlx::Error),
}

impl From<sqlx::Error> for Checked {
    fn from(e: sqlx::Error) -> Self {
        Self::Failed(e)
    }
}

/// The source of a vector view as sent, checked (None: not sent, the client
/// sends it only when it changed): the layer and the mask are ones the
/// caller may pick now (legacy checked the selection at every save), the
/// layer has a geometry MapX draws, the attributes are its columns; the
/// attribute's type is read from the layer, the kind of geometry is the one
/// asked, else the stored one, else the most frequent, always one present.
async fn vector_set(
    db: &sqlx::PgPool,
    project: &str,
    user: &User,
    role: Role,
    current: &ViewRow,
    sent: &Value,
) -> Result<Option<VectorSet>, Checked> {
    let Some(choice) = crate::view_source::parse_choice(sent).map_err(Checked::Refused)? else {
        return Ok(None);
    };
    if current.kind != "vt" {
        return Err(Checked::Refused("bad_source"));
    }
    // Choosing sources is for publishers (legacy source picker); a member
    // granted edit on a view edits its other fields.
    if role < Role::Publisher {
        return Err(Checked::Refused("bad_source"));
    }
    let picked: Vec<String> = [Some(&choice.layer), choice.mask.as_ref()]
        .into_iter()
        .flatten()
        .cloned()
        .collect();
    let ok = crate::view_source::readable(
        db,
        project,
        user.id,
        role,
        SourceQuery {
            text: "",
            ids: Some(&picked),
            limit: 2,
            kind: SourceKind::Vector,
        },
    )
    .await?;
    if ok.len() != picked.len() {
        return Err(Checked::Refused("bad_source"));
    }
    let layer = crate::view_source::info(db, &choice.layer)
        .await?
        .ok_or(Checked::Refused("bad_source"))?;
    let kinds: Vec<&str> = layer["geometry"]["kinds"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|k| k["kind"].as_str())
        .collect();
    let same_layer =
        current.data["source"]["layerInfo"]["name"].as_str() == Some(choice.layer.as_str());
    let stored = current.data["geometry"]["type"]
        .as_str()
        .filter(|_| same_layer);
    let geometry = choice
        .geometry
        .as_deref()
        .or(stored)
        .filter(|k| kinds.contains(k))
        .or_else(|| kinds.first().copied())
        .ok_or(Checked::Refused("no_geometry"))?
        .to_owned();
    if choice.geometry.as_deref().is_some_and(|k| k != geometry) {
        // Asked for a kind the layer does not hold.
        return Err(Checked::Refused("bad_geometry"));
    }
    let types: BTreeMap<&str, &str> = layer["attributes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| Some((a["name"].as_str()?, a["type"].as_str()?)))
        .collect();
    let attribute_type = types
        .get(choice.attribute.as_str())
        .ok_or(Checked::Refused("bad_attribute"))?
        .to_string();
    if choice
        .attributes
        .iter()
        .any(|a| !types.contains_key(a.as_str()))
    {
        return Err(Checked::Refused("bad_attribute"));
    }
    if let Some(mask) = &choice.mask {
        let m = crate::view_source::info(db, mask).await?;
        if m.is_none_or(|m| m["geometry"]["kind"].as_str().is_none()) {
            return Err(Checked::Refused("bad_source"));
        }
    }
    Ok(Some(VectorSet {
        choice,
        attribute_type,
        geometry,
    }))
}

/// The source of a raster view as sent, checked (None: not sent): raster
/// views only, its metadata link checked (`metadata_link`).
async fn raster_choice(
    db: &sqlx::PgPool,
    project: &str,
    user: &User,
    role: Role,
    current: &ViewRow,
    sent: &Value,
) -> Result<Option<RasterChoice>, Checked> {
    let Some(choice) = crate::view_raster::parse_choice(sent).map_err(Checked::Refused)? else {
        return Ok(None);
    };
    if current.kind != "rt" {
        return Err(Checked::Refused("bad_raster"));
    }
    metadata_link(
        db,
        project,
        user,
        role,
        current,
        choice.metadata_id.as_deref(),
    )
    .await?;
    Ok(Some(choice))
}

/// A metadata link of a raster or custom code view (`source.metadataId`):
/// one kept as it is exposes nothing new; an established one is not removed
/// (legacy required one); a new one is for publishers, to an external
/// source they may pick now (legacy checked it at every save).
async fn metadata_link(
    db: &sqlx::PgPool,
    project: &str,
    user: &User,
    role: Role,
    current: &ViewRow,
    asked: Option<&str>,
) -> Result<(), Checked> {
    let stored = current.data["source"]["metadataId"].as_str();
    match (asked, stored) {
        (Some(id), Some(s)) if id == s => return Ok(()),
        (None, Some(_)) => return Err(Checked::Refused("bad_metadata")),
        (None, None) => return Ok(()),
        _ => {}
    }
    if role < Role::Publisher {
        return Err(Checked::Refused("bad_metadata"));
    }
    let ids = [asked.unwrap_or_default().to_owned()];
    let ok = crate::view_source::readable(
        db,
        project,
        user.id,
        role,
        SourceQuery {
            text: "",
            ids: Some(&ids),
            limit: 1,
            kind: SourceKind::External,
        },
    )
    .await?;
    if ok.is_empty() {
        return Err(Checked::Refused("bad_metadata"));
    }
    Ok(())
}

/// The code of a custom code view as sent (legacy `view_edit_custom.R`):
/// `{methods, metadataId}`, custom code views only, by developers only
/// (`MAPX_DEVELOPER_IDS`, legacy developer role).
pub(crate) struct CodeChoice {
    pub methods: String,
    pub metadata_id: Option<String>,
}

/// Longest custom code kept (legacy had no bound; real views are a few KB).
const CODE_MAX: usize = 500_000;

async fn code_choice(
    db: &sqlx::PgPool,
    project: &str,
    user: &User,
    role: Role,
    current: &ViewRow,
    sent: &Value,
) -> Result<Option<CodeChoice>, Checked> {
    if sent.is_null() {
        return Ok(None);
    }
    if current.kind != "cc" || !user.is_developer {
        return Err(Checked::Refused("bad_code"));
    }
    let methods = sent["methods"]
        .as_str()
        .filter(|m| m.chars().count() <= CODE_MAX)
        .ok_or(Checked::Refused("bad_code"))?
        .to_owned();
    let metadata_id = match &sent["metadataId"] {
        Value::Null => None,
        Value::String(s) if crate::view_source::source_id_ok(s) => Some(s.clone()),
        _ => return Err(Checked::Refused("bad_metadata")),
    };
    metadata_link(db, project, user, role, current, metadata_id.as_deref()).await?;
    Ok(Some(CodeChoice {
        methods,
        metadata_id,
    }))
}

/// The style of a vector view as sent: vector views only.
fn style_choice(current: &ViewRow, sent: &Value) -> Result<Option<Value>, &'static str> {
    let Some(style) = crate::view_style::parse_style(sent)? else {
        return Ok(None);
    };
    if current.kind != "vt" {
        return Err("bad_style");
    }
    Ok(Some(style))
}

/// What a save writes: the version it was made from and the parts sent.
struct Changes<'a> {
    version_id: i64,
    general: Option<&'a General>,
    vector: Option<&'a VectorSet>,
    raster: Option<&'a RasterChoice>,
    code: Option<&'a CodeChoice>,
    style: Option<&'a Value>,
}

/// Texts by language as sent, over the stored entries that are not texts
/// (a legacy document may hold others: they stay as stored).
fn texts_over(stored: &Value, sent: &Map<String, Value>) -> Value {
    let mut out: Map<String, Value> = stored
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, v)| !v.is_string())
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    out.extend(sent.iter().map(|(k, v)| (k.clone(), v.clone())));
    Value::Object(out)
}

/// The keys of `data` a save sets, from the stored document and the parts sent.
fn data_patch(base: &Value, c: &Changes<'_>) -> Map<String, Value> {
    let mut set = Map::new();
    if let Some(g) = c.general {
        set.insert("title".into(), texts_over(&base["title"], &g.title));
        set.insert(
            "abstract".into(),
            texts_over(&base["abstract"], &g.abstract_),
        );
        // No key added for nothing (a legacy view may have no project list).
        if base.get("projects").is_some() || !g.projects.is_empty() {
            set.insert("projects".into(), json!(g.projects));
        }
    }
    if let Some(v) = c.vector {
        set.extend(crate::view_source::vector_patch(base, v));
    }
    if let Some(r) = c.raster {
        set.extend(crate::view_raster::raster_patch(base, r));
    }
    if let Some(code) = c.code {
        set.insert("methods".into(), json!(code.methods));
        // The source only for a new link: the rest stays as stored (legacy saved the code alone).
        let stored = base["source"]["metadataId"].as_str();
        if let Some(id) = code.metadata_id.as_deref().filter(|id| Some(*id) != stored) {
            let mut source = base["source"].as_object().cloned().unwrap_or_default();
            source.insert("metadataId".into(), json!(id));
            // The external source holds the metadata (legacy).
            source.remove("meta");
            set.insert("source".into(), Value::Object(source));
        }
    }
    if let Some(style) = c.style {
        // Over the style a source change reset (another layer or attribute).
        let stored = set
            .get("style")
            .cloned()
            .unwrap_or_else(|| base["style"].clone());
        set.extend(crate::view_style::style_patch(&stored, style));
    }
    set
}

/// A new metadata link: its source held while the version is written (a
/// delete of its last view waits, then keeps it); false when it went first.
async fn hold_new_metadata(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    base: &Value,
    c: &Changes<'_>,
) -> sqlx::Result<bool> {
    let stored = base["source"]["metadataId"].as_str();
    let asked = c
        .raster
        .and_then(|r| r.metadata_id.as_deref())
        .or_else(|| c.code.and_then(|k| k.metadata_id.as_deref()));
    let Some(m) = asked.filter(|m| Some(*m) != stored) else {
        return Ok(true);
    };
    let held = sqlx::query_scalar!(
        "select id from sources where id = $1 and type = 'external' for share",
        m
    )
    .fetch_optional(&mut **tx)
    .await?;
    Ok(held.is_some())
}

/// The new version in one transaction, the view row locked so two saves
/// from the same version cannot both pass the check. Parts not sent keep
/// the stored values (the General part: readers, editor groups and editors
/// by id too).
async fn write(
    db: &sqlx::PgPool,
    view: &str,
    user: &User,
    c: &Changes<'_>,
) -> sqlx::Result<Written> {
    let mut tx = db.begin().await?;
    sqlx::query!("select id from views where id = $1 for update", view)
        .fetch_one(&mut *tx)
        .await?;
    let base = sqlx::query!(
        r#"select id as "id!", project_id, data as "data!" from views_current where view_id = $1"#,
        view
    )
    .fetch_one(&mut *tx)
    .await?;
    if base.id != c.version_id {
        return Ok(Written::Stale);
    }
    if !hold_new_metadata(&mut tx, &base.data, c).await? {
        return Ok(Written::BadMetadata);
    }
    // Editors by id: a new one is a member of the view's own project
    // (legacy: its members); those already granted stay as they are.
    let granted = sqlx::query_scalar!(
        "select user_id from view_version_editors where version_id = $1",
        base.id
    )
    .fetch_all(&mut *tx)
    .await?;
    let editors = match c.general {
        Some(g) => {
            let added: Vec<i64> = g
                .editors
                .iter()
                .copied()
                .filter(|e| *e != user.id && !granted.contains(e))
                .collect();
            let members = sqlx::query_scalar!(
                r#"select count(*) as "n!" from project_members
                   where project_id = $1 and user_id = any($2)"#,
                base.project_id,
                &added,
            )
            .fetch_one(&mut *tx)
            .await?;
            if usize::try_from(members).unwrap_or(0) != added.len() {
                return Ok(Written::BadEditors);
            }
            // The caller is among the editors by id (legacy edit config).
            let mut editors = g.editors.clone();
            if !editors.contains(&user.id) {
                editors.push(user.id);
            }
            editors
        }
        // Another section alone: the grants as they are (legacy code save).
        None => granted,
    };
    let set = data_patch(&base.data, c);
    let readers = c.general.map(|g| g.readers.clone());
    let editor_groups = c.general.map(|g| g.editor_groups.clone());
    let new_id = sqlx::query_scalar!(
        r#"insert into view_versions (view_id, type, project_id, editor_id, modified_at,
                                    readers, editor_groups, data)
           select view_id, type, project_id, $2, now(),
                  coalesce($3::text[], readers::text[])::access_groups,
                  coalesce($4::text[], editor_groups::text[])::access_groups,
                  data || $5::jsonb
           from view_versions where id = $1
           returning id"#,
        base.id,
        user.id,
        readers.as_deref(),
        editor_groups.as_deref(),
        Value::Object(set),
    )
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query!(
        "insert into view_version_readers (version_id, user_id)
         select $2, user_id from view_version_readers where version_id = $1",
        base.id,
        new_id,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        "insert into view_version_editors (version_id, user_id) select $1, unnest($2::bigint[])",
        new_id,
        &editors,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Written::Saved(new_id))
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
    };
    let mut out = data.as_object().cloned().unwrap_or_default();
    out.extend(data_patch(data, &changes));
    Ok(Value::Object(out))
}
#[cfg(test)]
mod tests {
    use super::validate;
    use serde_json::json;

    fn body() -> serde_json::Value {
        json!({
            "versionId": "12",
            "title": { "en": " Lakes ", "fr": "", "pt-BR": "Lagos" },
            "abstract": { "en": "About lakes" },
            "projects": ["Q", "Q"],
            "readers": ["public", "self"],
            "editorGroups": ["publishers"],
            "editors": ["7", 3],
        })
    }

    #[test]
    fn a_general_section_keeps_texts_as_written() {
        let g = validate(&body()).expect("valid");
        assert_eq!(g.version_id, 12);
        // As written, blank entries too (a document read unchanged saves back equal).
        assert_eq!(
            serde_json::Value::Object(g.title),
            json!({ "en": " Lakes ", "fr": "", "pt-BR": "Lagos" })
        );
        assert_eq!(g.projects, ["Q"]);
        assert_eq!(g.readers, ["self", "public"]);
        assert_eq!(g.editors, [3, 7]);
    }

    #[test]
    fn a_broken_general_section_is_refused() {
        let cases = [
            ("versionId", json!("x"), "bad_version"),
            ("title", json!({ "fr": "Lacs" }), "title_required"),
            (
                "title",
                json!({ "en": "  ", "fr": "Lacs" }),
                "title_required",
            ),
            ("title", json!({ "en": "x".repeat(301) }), "too_long"),
            ("title", json!({ "EN!": "x", "en": "y" }), "bad_language"),
            ("abstract", json!({ "en": 3 }), "bad_text"),
            ("readers", json!(["everyone"]), "bad_groups"),
            ("editorGroups", json!(["members"]), "bad_groups"),
            ("editors", json!(["-1"]), "bad_editors"),
            ("projects", json!([""]), "bad_projects"),
        ];
        for (key, value, code) in cases {
            let mut b = body();
            b[key] = value;
            assert_eq!(validate(&b).err(), Some(code), "{key}");
        }
        let mut b = body();
        b["abstract"] = json!(null);
        assert!(validate(&b).is_ok(), "an abstract may be absent");
    }
}
