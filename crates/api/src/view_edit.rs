// SPDX-License-Identifier: GPL-3.0-or-later
//! Saving a view (docs/views.md, "Editing a view"): `PUT
//! /projects/{project}/views/{view}` writes the General section (legacy
//! `view_edit.R`, "edit config"): title, abstract, projects, reader groups,
//! editor groups and editors by id, as a new version of the view.
//!
//! - Only an editor of the view, in a project that shows it (`editable` of
//!   `views::readable`), saves it.
//! - The body names the version it was made from (`versionId`); another
//!   version saved since gives 409 `stale` (legacy only warned).
//! - The rest of the document is kept as stored: keys this section does not
//!   own pass through untouched, and readers granted by id are copied.
//! - The caller becomes the version's editor and is among its editors by id,
//!   as legacy.

use std::collections::BTreeSet;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Map, Value, json};

use crate::auth::Auth;
use crate::auth::store::User;
use crate::authz::{self, Refusal, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::views::ViewRow;

/// Legacy `validation.json`: `viewTitle` 1–300, `viewAbstract` up to 5000.
pub(crate) const TITLE_MAX: usize = 300;
pub(crate) const ABSTRACT_MAX: usize = 5000;
const MAX_PROJECTS: usize = 100;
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

/// Text by language: trimmed, blank entries dropped, each at most `max`
/// characters; `Err` on a bad tag, a non-string or a text too long.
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
        let text = text.as_str().ok_or("bad_text")?.trim();
        if !tag_ok(tag) {
            return Err("bad_language");
        }
        if text.chars().count() > max {
            return Err("too_long");
        }
        if !text.is_empty() {
            out.insert(tag.clone(), Value::String(text.to_owned()));
        }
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
    if !title.contains_key("en") {
        return Err("title_required");
    }
    let abstract_ = i18n(&body["abstract"], ABSTRACT_MAX)?;
    let list = body["projects"].as_array().ok_or("bad_projects")?;
    let mut projects = BTreeSet::new();
    for p in list {
        let p = p
            .as_str()
            .filter(|p| !p.is_empty() && p.len() <= 64)
            .ok_or("bad_projects")?;
        projects.insert(p.to_owned());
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
        projects: projects.into_iter().collect(),
        readers: groups(&body["readers"], &READER_GROUPS)?,
        editor_groups: groups(&body["editorGroups"], &EDITOR_GROUPS)?,
        editors: editors.into_iter().collect(),
    })
}

fn refuse(status: StatusCode, code: &str) -> Response {
    personal((status, Json(json!({ "error": code }))).into_response())
}

/// A view the caller edits in a project, with who they are there.
pub(crate) struct Editing {
    pub user: User,
    pub role: Role,
    pub view: ViewRow,
}

/// The view as its editor reads it, or the refusal: 401 signed out, 404
/// not readable there (as for a project the caller may not see), 403 read
/// but not edited.
pub(crate) async fn editing(
    auth: &Auth,
    headers: &HeaderMap,
    project: &str,
    view: &str,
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
    let row = crate::views::readable(db, project, Some(user.id), role, Some(view))
        .await
        .map_err(|e| internal(&e))?
        .pop()
        .ok_or_else(|| personal(Refusal::NotFound.into_response()))?;
    if !row.editable {
        return Err(personal(Refusal::Forbidden.into_response()));
    }
    Ok(Editing {
        user,
        role,
        view: row,
    })
}

/// `GET /projects/{project}/views/{view}/edit`: what the editor needs:
/// `{view, editors, members, projects}`. `editors`: ids granted edit on the
/// current version (decimal strings). `members`: `{id, email}` of the
/// view's project, for publishers and admins there only (legacy listed them
/// to its editors; members who edit see ids only). `projects`: `{id,
/// title}` where the caller publishes, and those the view already lists.
pub(crate) async fn form(
    State(st): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = st.auth() else {
        return unavailable();
    };
    let e = match editing(auth, &headers, &project, &view).await {
        Ok(e) => e,
        Err(refusal) => return refusal,
    };
    match form_lists(auth.db(), &e).await {
        Ok((editors, members, projects)) => personal(
            Json(json!({
                "view": e.view,
                "editors": editors,
                "members": members,
                "projects": projects,
            }))
            .into_response(),
        ),
        Err(err) => internal(&err),
    }
}

async fn form_lists(db: &sqlx::PgPool, e: &Editing) -> sqlx::Result<(Vec<String>, Value, Value)> {
    let version: i64 = e.view.version_id.parse().unwrap_or(0);
    let editors = sqlx::query_scalar!(
        "select user_id from view_version_editors where version_id = $1 order by user_id",
        version
    )
    .fetch_all(db)
    .await?
    .into_iter()
    .map(|id| id.to_string())
    .collect();
    let own = e.view.project_id.as_deref().unwrap_or("");
    let own_role = authz::project_role(db, Some(&e.user), own).await?;
    let members = if own_role >= Some(Role::Publisher) {
        sqlx::query_scalar!(
            r#"select coalesce(jsonb_agg(jsonb_build_object('id', u.id::text, 'email', u.email)
                                         order by u.email), '[]') as "m!"
               from project_members m join users u on u.id = m.user_id
               where m.project_id = $1 and not u.is_hidden"#,
            own
        )
        .fetch_one(db)
        .await?
    } else {
        json!([])
    };
    let listed: Vec<String> = e.view.data["projects"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|p| p.as_str().map(str::to_owned))
        .collect();
    let projects = sqlx::query_scalar!(
        r#"select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title) order by p.id),
                           '[]') as "p!"
           from projects p
           where p.id = any($2)
              or exists (select 1 from project_members m
                         where m.project_id = p.id and m.user_id = $1
                           and m.role in ('publisher', 'admin'))"#,
        e.user.id,
        &listed,
    )
    .fetch_one(db)
    .await?;
    Ok((editors, members, projects))
}

/// `PUT /projects/{project}/views/{view}`: `{versionId, title, abstract,
/// projects, readers, editorGroups, editors}` → `{view}`, the saved version
/// as `GET` reads it.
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
    } = match editing(auth, &headers, &project, &view).await {
        Ok(e) => e,
        Err(refusal) => return refusal,
    };
    let general = match validate(&body) {
        Ok(g) => g,
        Err(code) => return refuse(StatusCode::BAD_REQUEST, code),
    };
    // Projects: those already listed stay; a new one needs the caller to
    // publish there (legacy: the caller's publisher projects).
    let listed: BTreeSet<&str> = current.data["projects"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    for p in &general.projects {
        if listed.contains(p.as_str()) {
            continue;
        }
        match authz::project_role(db, Some(&user), p).await {
            Ok(Some(r)) if r >= Role::Publisher => {}
            Ok(_) => return refuse(StatusCode::BAD_REQUEST, "bad_projects"),
            Err(e) => return internal(&e),
        }
    }
    match write(db, &view, &user, &general).await {
        Ok(Written::Saved) => {}
        Ok(Written::Stale) => return refuse(StatusCode::CONFLICT, "stale"),
        Ok(Written::BadEditors) => return refuse(StatusCode::BAD_REQUEST, "bad_editors"),
        Err(e) => return internal(&e),
    }
    match crate::views::readable(db, &project, Some(user.id), role, Some(&view)).await {
        Ok(mut rows) => match rows.pop() {
            Some(row) => personal(Json(json!({ "view": row })).into_response()),
            // Saved, but no longer readable here (readers narrowed).
            None => personal(Json(json!({ "view": null })).into_response()),
        },
        Err(e) => internal(&e),
    }
}

enum Written {
    Saved,
    Stale,
    BadEditors,
}

/// The new version in one transaction, the view row locked so two saves
/// from the same version cannot both pass the check.
async fn write(db: &sqlx::PgPool, view: &str, user: &User, g: &General) -> sqlx::Result<Written> {
    let mut tx = db.begin().await?;
    sqlx::query!("select id from views where id = $1 for update", view)
        .fetch_one(&mut *tx)
        .await?;
    let base = sqlx::query!(
        r#"select id as "id!", project_id from views_current where view_id = $1"#,
        view
    )
    .fetch_one(&mut *tx)
    .await?;
    if base.id != g.version_id {
        return Ok(Written::Stale);
    }
    // Editors by id: members of the view's own project (legacy: its members).
    let mut editors = g.editors.clone();
    if !editors.contains(&user.id) {
        editors.push(user.id);
    }
    let members = sqlx::query_scalar!(
        r#"select count(*) as "n!" from project_members
           where project_id = $1 and user_id = any($2) and user_id <> $3"#,
        base.project_id,
        &g.editors,
        user.id,
    )
    .fetch_one(&mut *tx)
    .await?;
    let others = g.editors.iter().filter(|e| **e != user.id).count();
    if usize::try_from(members).unwrap_or(0) != others {
        return Ok(Written::BadEditors);
    }
    let set = json!({
        "title": g.title,
        "abstract": g.abstract_,
        "projects": g.projects,
    });
    let new_id = sqlx::query_scalar!(
        r#"insert into view_versions (view_id, type, project_id, editor_id, modified_at,
                                    readers, editor_groups, data)
           select view_id, type, project_id, $2, now(),
                  $3::text[]::access_groups, $4::text[]::access_groups, data || $5::jsonb
           from view_versions where id = $1
           returning id"#,
        base.id,
        user.id,
        &g.readers,
        &g.editor_groups,
        set,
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
    Ok(Written::Saved)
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
    fn a_general_section_is_trimmed_and_ordered() {
        let g = validate(&body()).expect("valid");
        assert_eq!(g.version_id, 12);
        assert_eq!(
            serde_json::Value::Object(g.title),
            json!({ "en": "Lakes", "pt-BR": "Lagos" })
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
