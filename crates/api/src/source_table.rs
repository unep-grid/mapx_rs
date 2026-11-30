// SPDX-License-Identifier: GPL-3.0-or-later
//! Source attribute table read and edit-permission routes:
//!
//! - `GET /projects/{id}/sources`: editable vector and tabular sources of a
//!   project, searchable by id or title (`?q=&limit=`).
//! - `GET /projects/{id}/sources/{source}/table`: keyset-paginated attribute
//!   table (`?q=&sort=&desc=1&after_gid=&offset=&limit=&count=0`) with column
//!   types, lightweight `__mx_geom_status`, active edit locks, and identity
//!   metadata.
//! - `GET /projects/{id}/sources/{source}/features/{gid}`: one feature's
//!   attributes, WGS84 `GeoJSON` geometry and bounding box.
//!
//! Editing requires a signed-in member with source edit ACL (owner, explicit
//! editor, matching editor group, project admin, or root). Geometry editing
//! additionally requires `user.is_developer` or `user.is_root`.

use axum::Json;
use axum::extract::{Path, RawQuery, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::auth::Auth;
use crate::auth::store::User;
use crate::authz::{self, Refusal, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::tiles::{BUILDS, TIMEOUT};
use crate::view_source::source_id_ok;

const DEFAULT_LIMIT: i32 = 100;
const MAX_LIMIT: i32 = 500;
const DEFAULT_SOURCES_LIMIT: i64 = 50;
const MAX_SOURCES_LIMIT: i64 = 200;

/// Groups that a role matches for `editor_groups` checks.
fn editor_groups_for(role: Role) -> Vec<String> {
    let mut g = Vec::new();
    if role >= Role::Member {
        g.push("members".to_owned());
    }
    if role >= Role::Publisher {
        g.push("publishers".to_owned());
    }
    if role >= Role::Admin {
        g.push("admins".to_owned());
    }
    g
}

/// Verified editable source and caller permissions.
#[derive(Debug, Clone)]
pub(crate) struct EditableSource {
    pub source_id: String,
    pub kind: String,
    pub title: Value,
    pub user: User,
    pub geometry_edit_allowed: bool,
}

/// Verifies that the caller is signed in, has at least `Role::Member` in
/// `project`, and holds edit permission on `source` (vector or tabular, with
/// an existing layer table).
pub(crate) async fn editable_source(
    auth: &Auth,
    headers: &HeaderMap,
    project: &str,
    source: &str,
) -> Result<EditableSource, Response> {
    let user = auth.user(headers).await.map_err(|e| internal(&e))?;
    let role = authz::project_role(auth.db(), user.as_ref(), project)
        .await
        .map_err(|e| internal(&e))?;
    let role = authz::require(user.as_ref(), role, Role::Member)
        .map_err(|r| personal(r.into_response()))?;
    let Some(user) = user else {
        return Err(personal(Refusal::SignInRequired.into_response()));
    };
    if !source_id_ok(source) {
        return Err(personal(Refusal::NotFound.into_response()));
    }
    let groups = editor_groups_for(role);
    let is_admin = user.is_root || role >= Role::Admin;
    let row = sqlx::query!(
        r#"select s.source_id as "source_id!",
                  s.type as "kind!",
                  coalesce(s.data #> '{meta,text,title}', '{}'::jsonb) as "title!",
                  (to_regclass(format('layers.%I', s.source_id)) is not null) as "has_layer!",
                  ($5::boolean
                   or s.editor_id = $3
                   or s.editor_groups::text[] && $4::text[]
                   or exists (select 1 from source_version_editors e
                              where e.version_id = s.id and e.user_id = $3)) as "can_edit!"
           from sources_current s
           where s.source_id = $1
             and s.project_id = $2
             and s.type in ('vector', 'tabular')"#,
        source,
        project,
        user.id,
        &groups,
        is_admin,
    )
    .fetch_optional(auth.db())
    .await
    .map_err(|e| internal(&e))?;

    let Some(row) = row.filter(|r| r.has_layer) else {
        return Err(personal(Refusal::NotFound.into_response()));
    };
    if !row.can_edit {
        return Err(personal(Refusal::Forbidden.into_response()));
    }
    let geometry_edit_allowed = user.is_developer || user.is_root;
    Ok(EditableSource {
        source_id: row.source_id,
        kind: row.kind,
        title: row.title,
        user,
        geometry_edit_allowed,
    })
}

/// Active locks on a source (`table` and/or `geometry`), ignoring expired ones.
pub(crate) async fn active_locks(db: &PgPool, source: &str) -> sqlx::Result<Value> {
    let rows = sqlx::query!(
        r#"select scope, session_id::text as "session_id!", user_id, email, expires_at
           from source_edit_locks
           where source_id = $1 and expires_at > now()"#,
        source
    )
    .fetch_all(db)
    .await?;

    let mut table = Value::Null;
    let mut geometry = Value::Null;
    for r in rows {
        let info = json!({
            "sessionId": r.session_id,
            "userId": r.user_id,
            "email": r.email,
            "expiresAt": r.expires_at,
        });
        match r.scope.as_str() {
            "table" => table = info,
            "geometry" => geometry = info,
            _ => {}
        }
    }
    Ok(json!({ "table": table, "geometry": geometry }))
}

#[derive(Debug, Default, PartialEq)]
struct SourceListQuery {
    text: String,
    limit: i64,
}

fn parse_list_query(raw: Option<&str>) -> Result<SourceListQuery, ()> {
    let mut q = SourceListQuery {
        text: String::new(),
        limit: DEFAULT_SOURCES_LIMIT,
    };
    let url =
        reqwest::Url::parse(&format!("http://q/?{}", raw.unwrap_or_default())).map_err(|_| ())?;
    for (k, v) in url.query_pairs() {
        match k.as_ref() {
            "q" => q.text = v.trim().to_lowercase(),
            "limit" => {
                q.limit = v
                    .parse()
                    .ok()
                    .filter(|n| (1..=MAX_SOURCES_LIMIT).contains(n))
                    .ok_or(())?;
            }
            _ => {}
        }
    }
    Ok(q)
}

#[derive(Debug, Default, PartialEq)]
struct TablePageQuery {
    search: Option<String>,
    sort: Option<String>,
    desc: bool,
    after_gid: Option<i64>,
    offset: i32,
    limit: i32,
    count: bool,
}

fn parse_table_query(raw: Option<&str>) -> Result<TablePageQuery, ()> {
    let mut q = TablePageQuery {
        limit: DEFAULT_LIMIT,
        count: true,
        ..TablePageQuery::default()
    };
    let url =
        reqwest::Url::parse(&format!("http://q/?{}", raw.unwrap_or_default())).map_err(|_| ())?;
    for (k, v) in url.query_pairs() {
        match k.as_ref() {
            "q" => {
                let s = v.trim();
                if !s.is_empty() {
                    q.search = Some(s.to_owned());
                }
            }
            "sort" => {
                if !v.is_empty() {
                    q.sort = Some(v.into_owned());
                }
            }
            "desc" => q.desc = v == "1",
            "after_gid" => q.after_gid = Some(v.parse().map_err(|_| ())?),
            "offset" => q.offset = v.parse().ok().filter(|n| *n >= 0).ok_or(())?,
            "limit" => {
                q.limit = v
                    .parse()
                    .ok()
                    .filter(|n| (1..=MAX_LIMIT).contains(n))
                    .ok_or(())?;
            }
            "count" => q.count = v != "0",
            _ => {}
        }
    }
    Ok(q)
}

/// `GET /projects/{id}/sources`: editable vector and tabular sources in `project`.
pub(crate) async fn list_editable(
    State(state): State<ProjectsState>,
    Path(project): Path<String>,
    RawQuery(raw): RawQuery,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let Ok(q) = parse_list_query(raw.as_deref()) else {
        return personal(
            (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "bad_query" })),
            )
                .into_response(),
        );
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
    let groups = editor_groups_for(role);
    let is_admin = user.is_root || role >= Role::Admin;
    let geometry_edit_allowed = user.is_developer || user.is_root;

    let rows = sqlx::query!(
        r#"select s.source_id as "source_id!",
                  s.type as "kind!",
                  coalesce(s.data #> '{meta,text,title}', '{}'::jsonb) as "title!"
           from sources_current s
           where s.project_id = $1
             and s.type in ('vector', 'tabular')
             and to_regclass(format('layers.%I', s.source_id)) is not null
             and ($4::boolean
                  or s.editor_id = $2
                  or s.editor_groups::text[] && $3::text[]
                  or exists (select 1 from source_version_editors e
                             where e.version_id = s.id and e.user_id = $2))
             and ($5 = ''
                  or strpos(lower(s.source_id), $5) > 0
                  or exists (select 1 from jsonb_each_text(s.data #> '{meta,text,title}') t
                             where strpos(lower(t.value), $5) > 0))
           order by coalesce(nullif(s.data #>> '{meta,text,title,en}', ''), s.source_id), s.source_id
           limit $6"#,
        project,
        user.id,
        &groups,
        is_admin,
        q.text,
        q.limit,
    )
    .fetch_all(auth.db())
    .await;

    match rows {
        Ok(list) => {
            let sources: Vec<Value> = list
                .into_iter()
                .map(|r| {
                    json!({
                        "id": r.source_id,
                        "type": r.kind,
                        "title": r.title,
                        "geometryEditAllowed": geometry_edit_allowed,
                    })
                })
                .collect();
            personal(Json(json!({ "sources": sources })).into_response())
        }
        Err(e) => internal(&e),
    }
}

/// `GET /projects/{id}/sources/{source}/table`: keyset-paginated attribute table.
pub(crate) async fn table_page(
    State(state): State<ProjectsState>,
    Path((project, source)): Path<(String, String)>,
    RawQuery(raw): RawQuery,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let Ok(q) = parse_table_query(raw.as_deref()) else {
        return personal(
            (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "bad_query" })),
            )
                .into_response(),
        );
    };
    let editable = match editable_source(auth, &headers, &project, &source).await {
        Ok(s) => s,
        Err(res) => return res,
    };
    let Ok(_permit) = BUILDS.acquire().await else {
        return internal(&"table builds closed");
    };

    let result: sqlx::Result<Option<(Option<Value>, Value, Value)>> = async {
        let mut tx = auth.db().begin().await?;
        sqlx::query_scalar!("select set_config('statement_timeout', $1, true)", TIMEOUT)
            .fetch_one(&mut *tx)
            .await?;
        let identity = if q.count {
            let id = sqlx::query_scalar!("select mapx_source_identity($1)", editable.source_id)
                .fetch_one(&mut *tx)
                .await?;
            if id.is_none() {
                tx.commit().await?;
                return Ok(None);
            }
            id
        } else {
            None
        };
        let page = sqlx::query_scalar!(
            "select mapx_source_table_page($1, $2, $3, $4, $5, $6, $7, $8)",
            editable.source_id,
            q.search,
            q.sort,
            q.desc,
            q.after_gid,
            q.offset,
            q.limit,
            q.count
        )
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        let Some(page) = page else {
            return Ok(None);
        };
        let locks = active_locks(auth.db(), &editable.source_id).await?;
        Ok(Some((identity, page, locks)))
    }
    .await;

    match result {
        Ok(Some((identity, mut page, locks))) => {
            if let Some(obj) = page.as_object_mut() {
                obj.insert("sourceId".into(), json!(editable.source_id));
                obj.insert("type".into(), json!(editable.kind));
                obj.insert("title".into(), editable.title);
                obj.insert(
                    "geometryEditAllowed".into(),
                    json!(editable.geometry_edit_allowed),
                );
                if let Some(id) = identity {
                    obj.insert("identity".into(), id);
                }
                obj.insert("locks".into(), locks);
            }
            personal(Json(page).into_response())
        }
        Ok(None) => personal(Refusal::NotFound.into_response()),
        Err(e) => internal(&e),
    }
}

/// `GET /projects/{id}/sources/{source}/features/{gid}`: single feature with `GeoJSON` & bbox.
pub(crate) async fn feature(
    State(state): State<ProjectsState>,
    Path((project, source, gid)): Path<(String, String, i64)>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let editable = match editable_source(auth, &headers, &project, &source).await {
        Ok(s) => s,
        Err(res) => return res,
    };
    let Ok(_permit) = BUILDS.acquire().await else {
        return internal(&"table builds closed");
    };

    let result: sqlx::Result<Option<Value>> = async {
        let mut tx = auth.db().begin().await?;
        sqlx::query_scalar!("select set_config('statement_timeout', $1, true)", TIMEOUT)
            .fetch_one(&mut *tx)
            .await?;
        let found = sqlx::query_scalar!(
            "select mapx_source_feature($1, $2)",
            editable.source_id,
            gid
        )
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(found)
    }
    .await;

    match result {
        Ok(Some(feat)) => personal(Json(feat).into_response()),
        Ok(None) => personal(Refusal::NotFound.into_response()),
        Err(e) => internal(&e),
    }
}

#[cfg(test)]
mod tests {
    use super::{TablePageQuery, parse_list_query, parse_table_query};

    #[test]
    fn table_query_parses_keyset_and_search() {
        let q = parse_table_query(Some(
            "q=%20Geneva%20&sort=pop&desc=1&after_gid=42&offset=10&limit=50&count=0",
        ))
        .expect("query");
        assert_eq!(
            q,
            TablePageQuery {
                search: Some("Geneva".into()),
                sort: Some("pop".into()),
                desc: true,
                after_gid: Some(42),
                offset: 10,
                limit: 50,
                count: false,
            }
        );
    }

    #[test]
    fn table_query_rejects_bad_limits_and_offsets() {
        assert!(parse_table_query(Some("limit=0")).is_err());
        assert!(parse_table_query(Some("limit=501")).is_err());
        assert!(parse_table_query(Some("offset=-1")).is_err());
        assert!(parse_table_query(Some("after_gid=abc")).is_err());
    }

    #[test]
    fn list_query_normalises_text_and_checks_limit() {
        let q = parse_list_query(Some("q=%20Water%20&limit=25")).expect("list query");
        assert_eq!(q.text, "water");
        assert_eq!(q.limit, 25);
        assert!(parse_list_query(Some("limit=0")).is_err());
        assert!(parse_list_query(Some("limit=201")).is_err());
    }
}
