// SPDX-License-Identifier: GPL-3.0-or-later
//! Project routes (docs/projects.md): the projects a caller may see, one
//! project, the caller's role and favourites. Visibility and roles follow
//! `authz` (docs/auth.md, "Roles"); a project the caller may not see answers
//! 404, as a missing one. Every answer is personal: never cached.

use std::sync::Arc;

use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, put};
use axum::{Json, Router};
use serde::Serialize;
use serde_json::{Value, json};

use crate::auth::Auth;
use crate::auth::store::User;
use crate::authz::{self, Refusal, Role};

/// State of the project routes.
#[derive(Debug, Clone)]
pub struct ProjectsState {
    auth: Option<Auth>,
    /// `MAPX_PROJECT_DEFAULT`.
    default_project: Option<Arc<str>>,
    /// `MAPX_APP_URL`, without a trailing slash.
    app_url: Option<Arc<str>>,
    /// Active multi-user source editing WebSocket rooms.
    edit_hub: Arc<crate::source_edit_ws::EditHub>,
}

impl ProjectsState {
    pub(crate) fn auth(&self) -> Option<&Auth> {
        self.auth.as_ref()
    }

    pub(crate) fn default_project(&self) -> Option<&str> {
        self.default_project.as_deref()
    }

    pub(crate) fn app_url(&self) -> Option<&str> {
        self.app_url.as_deref()
    }

    pub(crate) fn edit_hub(&self) -> Arc<crate::source_edit_ws::EditHub> {
        self.edit_hub.clone()
    }
}

/// Routes under `/projects`; without the auth service every request answers 503.
pub fn routes(
    auth: Option<Auth>,
    default_project: Option<String>,
    app_url: Option<String>,
) -> Router {
    let state = ProjectsState {
        auth,
        default_project: default_project.map(Arc::from),
        app_url: app_url.map(|u| Arc::from(u.trim_end_matches('/'))),
        edit_hub: Arc::new(crate::source_edit_ws::EditHub::new()),
    };
    Router::new()
        .route("/projects", get(list).post(crate::project_create::create))
        .route("/projects/default", get(default))
        .route(
            "/projects/{id}",
            get(one).delete(crate::project_delete::delete),
        )
        .route(
            "/projects/{id}/deletion",
            get(crate::project_delete::analysis),
        )
        .route(
            "/projects/{id}/archived",
            put(crate::project_lifecycle::set_archived),
        )
        .route(
            "/projects/{id}/featured",
            put(crate::project_lifecycle::set_featured),
        )
        .route("/projects/{id}/role", get(role))
        .merge(view_routes())
        .merge(source_routes())
        .route(
            "/projects/{id}/settings",
            get(crate::project_settings::get).put(crate::project_settings::put),
        )
        .route(
            "/projects/{id}/invitations",
            axum::routing::post(crate::invitations::invite),
        )
        .route(
            "/projects/invitations/preview",
            axum::routing::post(crate::invitations::preview),
        )
        .route(
            "/projects/invitations/accept",
            axum::routing::post(crate::invitations::accept),
        )
        .route(
            "/projects/{id}/members",
            get(crate::members::list)
                .put(crate::members::update)
                .post(crate::members::add),
        )
        .route(
            "/projects/{id}/favorite",
            put(favorite_set).delete(favorite_clear),
        )
        .with_state(state)
}

/// A project as the browser and the header show it. Texts are i18n objects
/// (language tag to text): the app picks the language.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(
    clippy::struct_excessive_bools,
    reason = "independent JSON flags of the API answer, not a state machine"
)]
pub struct ProjectItem {
    pub id: String,
    pub title: Value,
    pub description: Value,
    pub org_name: Option<String>,
    pub topics: Vec<String>,
    pub featured_rank: Option<i32>,
    pub archived: bool,
    /// The configured default project (never archived, never deleted).
    pub is_default: bool,
    pub is_public: bool,
    pub allow_join: bool,
    pub has_logo: bool,
    /// ISO 8601.
    pub created_at: Option<String>,
    /// ISO 8601.
    pub modified_at: Option<String>,
    pub role: Role,
    /// A membership row exists (root is admin everywhere without one).
    pub is_member: bool,
    pub is_favorite: bool,
    pub view_count: i64,
    pub member_count: i64,
    /// Map settings applied when the project opens (docs/projects.md, "Map
    /// settings on open"): legacy `map_position`, `map_projection` as stored.
    pub map_position: Option<Value>,
    pub map_projection: Option<Value>,
    pub map_boundary_type: String,
    pub countries: Vec<String>,
    pub theme: Option<String>,
}

/// The projects `user` may see (one when `only` is set), by id.
pub(crate) async fn visible(
    db: impl sqlx::PgExecutor<'_>,
    user: Option<&User>,
    only: Option<&str>,
) -> sqlx::Result<Vec<ProjectItem>> {
    let root = user.is_some_and(|u| u.is_root);
    let rows = sqlx::query!(
        r#"with view_counts as (
               select project_id, count(*) as n from views_current group by project_id
           ),
           member_counts as (
               select project_id, count(*) as n from project_members group by project_id
           ),
           favorites as (
               select jsonb_array_elements_text(preferences -> 'favorite_projects') as id
               from users
               where id = $1 and jsonb_typeof(preferences -> 'favorite_projects') = 'array'
           )
           select p.id, p.title, p.description, p.org_name, p.topics, p.featured_rank,
                  p.is_legacy, p.is_public, p.is_active, p.allow_join,
                  p.map_position, p.map_projection, p.map_boundary_type, p.countries, p.theme_ref,
                  coalesce(p.logo, '') <> '' as "has_logo!",
                  to_json(p.created_at) #>> '{}' as created_at,
                  to_json(p.modified_at) #>> '{}' as modified_at,
                  m.role as "membership?: String",
                  coalesce(vc.n, 0) as "view_count!",
                  coalesce(mc.n, 0) as "member_count!",
                  exists (select 1 from favorites f where f.id = p.id) as "is_favorite!"
           from projects p
           left join project_members m on m.project_id = p.id and m.user_id = $1
           left join view_counts vc on vc.project_id = p.id
           left join member_counts mc on mc.project_id = p.id
           where ($2 or (p.is_active and (p.is_public or m.role is not null)))
             and ($3::text is null or p.id = $3)
           order by p.id"#,
        user.map(|u| u.id),
        root,
        only,
    )
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .filter_map(|r| {
            // The same rules as every project route; the query only narrows.
            let role =
                authz::effective_role(root, r.is_active, r.is_public, r.membership.as_deref())?;
            Some(ProjectItem {
                id: r.id,
                title: r.title,
                description: r.description,
                org_name: r.org_name,
                topics: r.topics,
                featured_rank: r.featured_rank,
                archived: r.is_legacy,
                is_default: false,
                is_public: r.is_public,
                allow_join: r.allow_join,
                has_logo: r.has_logo,
                created_at: r.created_at,
                modified_at: r.modified_at,
                role,
                is_member: r.membership.is_some(),
                is_favorite: r.is_favorite,
                view_count: r.view_count,
                member_count: r.member_count,
                map_position: r.map_position,
                map_projection: r.map_projection,
                map_boundary_type: r.map_boundary_type,
                countries: r.countries,
                theme: r.theme_ref,
            })
        })
        .collect())
}

pub(crate) fn unavailable() -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({ "error": "unavailable" })),
    )
        .into_response()
}

pub(crate) fn internal(e: &dyn std::fmt::Display) -> Response {
    tracing::error!(error = %e, "projects");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({ "error": "internal" })),
    )
        .into_response()
}

/// Personal answers, refusals included: never cached (a 404 seen before
/// signing in must not hide the project after).
pub(crate) fn personal(res: Response) -> Response {
    ([(header::CACHE_CONTROL, "no-store")], res).into_response()
}

/// `{projects: [...]}`: every project the caller may see.
/// Marks the configured default project among `projects`.
fn mark_default(mut projects: Vec<ProjectItem>, default: Option<&str>) -> Vec<ProjectItem> {
    for p in &mut projects {
        p.is_default = default == Some(p.id.as_str());
    }
    projects
}

async fn list(
    State(ProjectsState {
        auth,
        default_project,
        ..
    }): State<ProjectsState>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = auth else {
        return unavailable();
    };
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    match visible(auth.db(), user.as_ref(), None).await {
        Ok(projects) => personal(
            Json(json!({ "projects": mark_default(projects, default_project.as_deref()) }))
                .into_response(),
        ),
        Err(e) => internal(&e),
    }
}

/// `{id}`: the configured default project when the caller may see it, else
/// null (not configured, missing, or hidden from the caller). The app then
/// opens no project.
async fn default(State(state): State<ProjectsState>, headers: HeaderMap) -> Response {
    let Some(auth) = state.auth else {
        return unavailable();
    };
    let Some(id) = state.default_project else {
        return personal(Json(json!({ "id": null })).into_response());
    };
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    match authz::project_role(auth.db(), user.as_ref(), &id).await {
        Ok(role) => personal(Json(json!({ "id": role.map(|_| id.as_ref()) })).into_response()),
        Err(e) => internal(&e),
    }
}

/// One project, as in the list, or 404.
async fn one(
    State(ProjectsState {
        auth,
        default_project,
        ..
    }): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = auth else {
        return unavailable();
    };
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    match visible(auth.db(), user.as_ref(), Some(&id)).await {
        Ok(found) => personal(
            match mark_default(found, default_project.as_deref()).pop() {
                Some(p) => Json(p).into_response(),
                None => Refusal::NotFound.into_response(),
            },
        ),
        Err(e) => internal(&e),
    }
}

/// `{project, role, root}`, or 404 when the project is not visible.
async fn role(
    State(ProjectsState { auth, .. }): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = auth else {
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
    personal(match authz::require(user.as_ref(), role, Role::Guest) {
        Ok(role) => {
            Json(json!({ "project": id, "role": role, "root": user.is_some_and(|u| u.is_root) }))
                .into_response()
        }
        Err(refusal) => refusal.into_response(),
    })
}

/// The signed-in caller of a favourite change on a visible project.
async fn favorite_caller(auth: &Auth, headers: &HeaderMap, id: &str) -> Result<User, Response> {
    let user = auth.user(headers).await.map_err(|e| internal(&e))?;
    let role = authz::project_role(auth.db(), user.as_ref(), id)
        .await
        .map_err(|e| internal(&e))?;
    if role.is_none() {
        return Err(personal(Refusal::NotFound.into_response()));
    }
    user.ok_or_else(|| personal(Refusal::SignInRequired.into_response()))
}

/// Adds the project to the caller's favourites (kept, as in legacy MapX, in
/// `preferences.favorite_projects`); idempotent.
async fn favorite_set(
    State(ProjectsState { auth, .. }): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = auth else {
        return unavailable();
    };
    let user = match favorite_caller(&auth, &headers, &id).await {
        Ok(u) => u,
        Err(res) => return res,
    };
    let done = sqlx::query!(
        r#"update users
           set preferences = jsonb_set(
               preferences,
               '{favorite_projects}',
               case
                   when jsonb_typeof(preferences -> 'favorite_projects') <> 'array' or preferences -> 'favorite_projects' is null
                       then jsonb_build_array($2::text)
                   when preferences -> 'favorite_projects' ? $2 then preferences -> 'favorite_projects'
                   else (preferences -> 'favorite_projects') || to_jsonb($2::text)
               end)
           where id = $1"#,
        user.id,
        id,
    )
    .execute(auth.db())
    .await;
    match done {
        Ok(_) => personal(StatusCode::NO_CONTENT.into_response()),
        Err(e) => internal(&e),
    }
}

/// Removes the project from the caller's favourites; idempotent.
async fn favorite_clear(
    State(ProjectsState { auth, .. }): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = auth else {
        return unavailable();
    };
    let user = match favorite_caller(&auth, &headers, &id).await {
        Ok(u) => u,
        Err(res) => return res,
    };
    let done = sqlx::query!(
        r#"update users
           set preferences = jsonb_set(preferences, '{favorite_projects}', (preferences -> 'favorite_projects') - $2::text)
           where id = $1 and jsonb_typeof(preferences -> 'favorite_projects') = 'array'"#,
        user.id,
        id,
    )
    .execute(auth.db())
    .await;
    match done {
        Ok(_) => personal(StatusCode::NO_CONTENT.into_response()),
        Err(e) => internal(&e),
    }
}

/// The views of a project: list, one, edit, create and delete, tiles, table, metadata.
fn view_routes() -> Router<ProjectsState> {
    Router::new()
        .route(
            "/projects/{id}/views",
            get(crate::views::list).post(crate::view_lifecycle::create),
        )
        .route(
            "/projects/{id}/views/{view}",
            get(crate::views::one)
                .put(crate::view_edit::save)
                .delete(crate::view_lifecycle::delete),
        )
        .route("/projects/{id}/views-state", put(crate::views_state::save))
        .route(
            "/projects/{id}/views/{view}/extent",
            get(crate::tiles::extent),
        )
        .route(
            "/projects/{id}/views/{view}/edit",
            get(crate::view_edit::form),
        )
        .route(
            "/projects/{id}/views/{view}/edit/projects",
            get(crate::view_edit::search_projects),
        )
        .route(
            "/projects/{id}/views/{view}/edit/members",
            get(crate::view_edit::search_members),
        )
        .route(
            "/projects/{id}/views/{view}/edit/sources/{source}",
            get(crate::view_edit::source_info),
        )
        .route(
            "/projects/{id}/views/{view}/summary",
            get(crate::tiles::summary),
        )
        .route(
            "/projects/{id}/views/{view}/classes",
            get(crate::view_classes::classes),
        )
        .route(
            "/projects/{id}/views/{view}/metadata",
            get(crate::view_meta::metadata),
        )
        .route(
            "/projects/{id}/views/{view}/table",
            get(crate::view_table::table),
        )
        .route(
            "/projects/{id}/views/{view}/tiles/{z}/{x}/{y}",
            get(crate::tiles::tile),
        )
}

/// Editable source attribute tables and features of a project.
fn source_routes() -> Router<ProjectsState> {
    Router::new()
        .route(
            "/projects/{id}/sources/search",
            get(crate::source_search::handler),
        )
        .route(
            "/projects/{id}/sources/{source}/preview",
            get(crate::source_preview::handler),
        )
        .route(
            "/projects/{id}/sources/{source}/can-edit",
            get(crate::source_table::can_edit),
        )
        .route(
            "/projects/{id}/sources/{source}/table",
            get(crate::source_table::table_page),
        )
        .route(
            "/projects/{id}/sources/{source}/features/{gid}",
            get(crate::source_table::feature),
        )
        .route(
            "/projects/{id}/sources/{source}/edit/ws",
            get(crate::source_edit_ws::ws_handler),
        )
}
