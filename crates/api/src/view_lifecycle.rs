// SPDX-License-Identifier: GPL-3.0-or-later
//! Creating and deleting a view (docs/views.md, "Creating and deleting
//! views"; legacy Toolbox "Create a new view", `tools_view_new.R`, and
//! `api/modules/view/lifecycle.js`).
//!
//! - `POST /projects/{project}/views` `{type, title: {lang: text}}`:
//!   publishers of the project create a view of a type (vector, raster,
//!   story map; custom code: developers too), a draft read and edited by its
//!   creator (`self`). A raster or custom code view comes with its external
//!   metadata source, titled as the view (legacy). Answers `{id}`.
//! - `DELETE /projects/{project}/views/{view}`: an editor of the view, in
//!   its own project, deletes it with all its versions; an external metadata
//!   source of the project that no other view uses goes with it (legacy).
//!   Answers `{id, sourceDeleted}`.

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use crate::authz::{self, Refusal, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::upload::ids;
use crate::view_edit::editing;

const TYPES: [&str; 5] = ["vt", "rt", "sm", "cc", "vz"];
const TITLE_MAX: usize = 300;

fn refuse(status: StatusCode, code: &str) -> Response {
    personal((status, Json(json!({ "error": code }))).into_response())
}

/// One title in one language, as the legacy form asked for it.
fn title(v: &Value) -> Result<(String, String), &'static str> {
    let obj = v.as_object().ok_or("title_required")?;
    let mut it = obj.iter();
    let (Some((lang, text)), None) = (it.next(), it.next()) else {
        return Err("title_required");
    };
    let text = text.as_str().map(str::trim).unwrap_or_default();
    let lang_ok = (2..=3).contains(&lang.len()) && lang.chars().all(|c| c.is_ascii_lowercase());
    if !lang_ok {
        return Err("bad_language");
    }
    if text.is_empty() {
        return Err("title_required");
    }
    if text.chars().count() > TITLE_MAX {
        return Err("too_long");
    }
    Ok((lang.clone(), text.to_owned()))
}

pub(crate) async fn create(
    State(st): State<ProjectsState>,
    Path(project): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let Some(auth) = st.auth() else {
        return unavailable();
    };
    let db = auth.db();
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    let role = match authz::project_role(db, user.as_ref(), &project).await {
        Ok(r) => r,
        Err(e) => return internal(&e),
    };
    if let Err(refusal) = authz::require(user.as_ref(), role, Role::Publisher) {
        return personal(refusal.into_response());
    }
    let Some(user) = user else {
        return personal(Refusal::SignInRequired.into_response());
    };
    let Some(kind) = body["type"].as_str().filter(|k| TYPES.contains(k)) else {
        return refuse(StatusCode::BAD_REQUEST, "bad_type");
    };
    if kind == "cc" && !user.is_developer {
        return personal(Refusal::Forbidden.into_response());
    }
    let (lang, text) = match title(&body["title"]) {
        Ok(t) => t,
        Err(code) => return refuse(StatusCode::BAD_REQUEST, code),
    };
    let (Ok(view_id), Ok(source_id)) = (ids::view_id(), ids::source_id()) else {
        return internal(&"no randomness");
    };
    let titled = json!({ &lang: &text });
    // Raster and custom code views hold their metadata in an external source.
    let external = matches!(kind, "rt" | "cc");
    let mut source = match kind {
        "rt" => json!({ "type": "raster", "tiles": [] }),
        _ => json!({}),
    };
    if external {
        source["metadataId"] = json!(source_id);
    }
    let data = json!({ "title": titled, "abstract": {}, "source": source });
    let created = async {
        let mut tx = db.begin().await?;
        if external {
            sqlx::query!(
                "insert into sources (id, type) values ($1, 'external')",
                source_id
            )
            .execute(&mut *tx)
            .await?;
            sqlx::query!(
                "insert into source_versions (source_id, type, project_id, editor_id, modified_at,
                                              readers, editor_groups, data)
                 values ($1, 'external', $2, $3, now(), '{publishers}', '{publishers}',
                         jsonb_build_object('meta', jsonb_build_object('text',
                           jsonb_build_object('title', $4::jsonb, 'abstract', '{}'::jsonb))))",
                source_id,
                project,
                user.id,
                titled,
            )
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query!(
            "insert into views (id, type) values ($1, $2)",
            view_id,
            kind
        )
        .execute(&mut *tx)
        .await?;
        sqlx::query!(
            "insert into view_versions (view_id, type, project_id, editor_id, modified_at,
                                        readers, editor_groups, data)
             values ($1, $2, $3, $4, now(), '{self}', '{self}', $5)",
            view_id,
            kind,
            project,
            user.id,
            data,
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await
    };
    match created.await {
        Ok(()) => personal((StatusCode::CREATED, Json(json!({ "id": view_id }))).into_response()),
        Err(e) => internal(&e),
    }
}

enum Deleted {
    Done(Option<String>),
    Gone,
    Stale,
}

pub(crate) async fn delete(
    State(st): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = st.auth() else {
        return unavailable();
    };
    let db = auth.db();
    // Who may: an editor in its own project, on the version read here; the
    // transaction below deletes that version or nothing (a save meanwhile:
    // 409, the rights are checked again on the next try).
    let checked = match editing(auth, &headers, &project, &view, true).await {
        Ok(e) => e.view.version_id.parse::<i64>().unwrap_or(0),
        Err(refusal) => return refusal,
    };
    let deleted = async {
        let mut tx = db.begin().await?;
        let locked = sqlx::query_scalar!("select id from views where id = $1 for update", view)
            .fetch_optional(&mut *tx)
            .await?;
        if locked.is_none() {
            return Ok(Deleted::Gone);
        }
        let current = sqlx::query!(
            r#"select id as "id!", type as "kind!", data #>> '{source,metadataId}' as meta
               from views_current where view_id = $1"#,
            view
        )
        .fetch_one(&mut *tx)
        .await?;
        if current.id != checked {
            return Ok(Deleted::Stale);
        }
        // A raster or custom code view's external metadata source (legacy), locked
        // so a save linking it meanwhile waits and then finds it gone.
        let meta = current
            .meta
            .filter(|_| matches!(current.kind.as_str(), "rt" | "cc"));
        if let Some(m) = &meta {
            sqlx::query!("select id from sources where id = $1 for update", m)
                .fetch_optional(&mut *tx)
                .await?;
        }
        sqlx::query!("delete from views where id = $1", view)
            .execute(&mut *tx)
            .await?;
        let mut source_deleted: Option<String> = None;
        if let Some(meta) = meta {
            // Of this project, external, and of no other view.
            source_deleted = sqlx::query_scalar!(
                r#"delete from sources s
                   where s.id = $1 and s.type = 'external'
                     and exists (select 1 from sources_current c
                                 where c.source_id = s.id and c.project_id = $2)
                     and not exists (select 1 from views_current v
                                     where v.data #>> '{source,metadataId}' = s.id)
                   returning s.id"#,
                meta,
                project,
            )
            .fetch_optional(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok::<_, sqlx::Error>(Deleted::Done(source_deleted))
    };
    match deleted.await {
        Ok(Deleted::Done(source)) => {
            personal(Json(json!({ "id": view, "sourceDeleted": source })).into_response())
        }
        Ok(Deleted::Gone) => personal(Refusal::NotFound.into_response()),
        Ok(Deleted::Stale) => refuse(StatusCode::CONFLICT, "stale"),
        Err(err) => internal(&err),
    }
}
