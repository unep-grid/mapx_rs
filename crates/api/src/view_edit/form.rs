// SPDX-License-Identifier: GPL-3.0-or-later
//! What the editor reads: the form of a view and the searches of its pickers (projects, members, sources).

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Map, Value, json};

use crate::authz::{self, Refusal, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::view_source::{SourceKind, SourceQuery};
use crate::views::ViewRow;

use super::{Editing, editing, refuse};

/// Keys of `data` the editor's sections read; the rest stays on the server
/// (a story or a style can be large, and the save merges into the stored
/// document).
const FORM_KEYS: [&str; 9] = [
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
    // The layer and settings of a zartigl view.
    "zartigl",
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
/// `{view, editors, author, projects, sources}`. `view`: the stored view with the keys of
/// `data` the sections read. `editors`: `{id, email}` granted edit on the
/// current version, `email` null unless the caller publishes in the view's
/// project (legacy listed members to its editors; members who edit see ids).
/// `projects`: `{id, title}` of the projects the view lists, `title` empty
/// for those the caller does not see. `sources`: `{id, title}` of the layer
/// and mask a vector view uses. `author`: the e-mail of the view's author
/// (group `self`) as the metadata gives it, or null. `pickSources`: the caller may choose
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
    let lists = match form_lists(auth.db(), &e).await {
        Ok(l) => l,
        Err(err) => return internal(&err),
    };
    // The vector layers of the archive of a `PMTiles` view (its layer and attribute pickers).
    let layers = match super::hosted::layers_of(auth.db(), &e.view).await {
        Ok(l) => l,
        Err(err) => return internal(&err),
    };
    // The bands of the COG of a hosted raster view (its style window).
    let cog = match super::hosted::cog_of(auth.db(), &e.view).await {
        Ok(c) => c,
        Err(err) => return internal(&err),
    };
    // The view's author (group `self`), named as in its metadata.
    let author = match crate::view_meta::author_email(auth.db(), Some(&e.user), &e.view).await {
        Ok(a) => a,
        Err(err) => return internal(&err),
    };
    let (editors, projects, sources) = lists;
    personal(
        Json(json!({
            "view": form_view(&e.view),
            "editors": editors,
            "author": author,
            "projects": projects,
            "sources": sources,
            // Choosing sources (layer, mask, metadata) is for publishers.
            "pickSources": e.role >= Role::Publisher,
            // Writing custom code is for developers (legacy developer role).
            "writeCode": e.user.is_developer,
            "layers": layers,
            "cog": cog,
        }))
        .into_response(),
    )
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
/// Far past any project.
const MAX_OFFSET: i64 = 1_000_000;
const QUERY_MAX: usize = 100;

#[derive(serde::Deserialize)]
pub(crate) struct Search {
    #[serde(default)]
    q: String,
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

/// What the member search asks: an address, a role, a page.
#[derive(serde::Deserialize)]
pub(crate) struct MemberSearch {
    #[serde(default)]
    q: String,
    #[serde(default)]
    role: String,
    #[serde(default)]
    offset: String,
}

/// `GET /projects/{project}/views/{view}/edit/members?q=&role=&offset=`:
/// `{members: [{id, email, role}], total, next, roles}`: the members of the
/// view's project whose address holds `q`, of `role` when asked, 20 a page
/// from `offset` (`next`: the offset of the next page, or null), for
/// publishers and admins there (403 otherwise). `roles` counts what `q`
/// matches by role, whatever the role asked. Hidden users are left out.
pub(crate) async fn search_members(
    State(st): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    Query(search): Query<MemberSearch>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = st.auth() else {
        return unavailable();
    };
    let e = match editing(auth, &headers, &project, &view, true).await {
        Ok(e) => e,
        Err(refusal) => return refusal,
    };
    let Some(q) = query_text(&Search { q: search.q }) else {
        return refuse(StatusCode::BAD_REQUEST, "too_long");
    };
    let offset = match search.offset.as_str() {
        "" => Some(0),
        v => v
            .parse::<i64>()
            .ok()
            .filter(|n| (0..=1_000_000).contains(n)),
    };
    let (Some(offset), true) = (
        offset,
        matches!(search.role.as_str(), "" | "member" | "publisher" | "admin"),
    ) else {
        return refuse(StatusCode::BAD_REQUEST, "bad_query");
    };
    match sees_members(auth.db(), &e).await {
        Ok(true) => {}
        Ok(false) => return personal(Refusal::Forbidden.into_response()),
        Err(err) => return internal(&err),
    }
    let found = sqlx::query_scalar!(
        r#"with matched as (
               select u.id, u.email::text as email, m.role::text as role
               from project_members m join users u on u.id = m.user_id
               where m.project_id = $1 and not u.is_hidden
                 and ($2 = '' or strpos(lower(u.email::text), $2) > 0)
           ),
           asked as (select * from matched x where $3 = '' or x.role = $3)
           select jsonb_build_object(
               'members', coalesce((
                   select jsonb_agg(jsonb_build_object(
                       'id', p.id::text, 'email', p.email, 'role', p.role) order by p.email)
                   from (select * from asked order by email offset $4 limit $5) p), '[]'),
               'total', (select count(*) from asked),
               'roles', coalesce((
                   select jsonb_object_agg(r.role, r.n)
                   from (select role, count(*) as n from matched group by role) r), '{}')
           ) as "found!""#,
        e.view.project_id.as_deref().unwrap_or(""),
        q,
        search.role,
        offset,
        SEARCH_LIMIT,
    )
    .fetch_one(auth.db())
    .await;
    match found {
        Ok(mut m) => {
            // Never an offset the route would refuse.
            let end = offset + SEARCH_LIMIT;
            let more = m["total"].as_i64().unwrap_or(0) > end && end <= MAX_OFFSET;
            m["next"] = if more {
                json!(end)
            } else {
                serde_json::Value::Null
            };
            personal(Json(m).into_response())
        }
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
