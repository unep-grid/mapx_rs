// SPDX-License-Identifier: GPL-3.0-or-later
//! The source search of a project: the one list behind every source picker
//! (toolbox, view editor, joins…; legacy source browser).
//!
//! `GET /projects/{id}/sources/search` finds the sources of the project the
//! caller may read (publishers; legacy `getSourcesListByRoles`) or edit
//! (`capability=edit`: members, tables only), with what tells them apart
//! (type, geometry, editor, date, size, use), filters, sorts, pages and
//! facets. The SQL of what a caller may pick is `mapx_sources_matched` over
//! the view `sources_described` (migration `source_search`): sizes are the
//! planner's estimates and the geometry is the declared one of the column,
//! so nothing scans a layer.
//!
//! Query: `accept`* / `accept_geometry`* (the scope of the picker: types and
//! geometry kinds it lists; facets stay inside it), `q` (id, titles, tags),
//! `type`*, `geometry`* (filters of the user), `editor` (user id),
//! `tag`, `from` / `to` (modification days, UTC), `rows_min` / `rows_max`,
//! `capability` (`read` | `edit`), `exclude`* (ids), `sort` (`title` |
//! `modified` | `rows`), `desc=1`, `lang` (titles), `offset`, `limit`
//! (`*`: may repeat).
use axum::Json;
use axum::extract::{Path, RawQuery, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use sqlx::PgPool;
use time::{Date, Month};

use crate::authz::{self, Refusal, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::view_source::source_id_ok;

const DEFAULT_LIMIT: i64 = 30;
const MAX_LIMIT: i64 = 100;
/// Far past any project.
const MAX_OFFSET: i64 = 1_000_000;
const QUERY_MAX: usize = 100;
/// Most values of a repeated filter.
const MANY_MAX: usize = 50;

const TYPES: [&str; 6] = ["vector", "tabular", "join", "external", "pmtiles", "cog"];
/// `unknown`: a geometry column without a declared kind.
const GEOMETRIES: [&str; 4] = ["point", "line", "polygon", "unknown"];
const SORTS: [&str; 3] = ["title", "modified", "rows"];

/// What a search asks (see the module).
#[derive(Debug, PartialEq)]
struct SearchQuery {
    /// The scope of the picker: nothing else is listed or counted.
    accept: Vec<String>,
    accept_geometry: Vec<String>,
    text: String,
    types: Vec<String>,
    geometries: Vec<String>,
    editor: Option<i64>,
    tag: String,
    from: Option<Date>,
    to: Option<Date>,
    rows_min: Option<i64>,
    rows_max: Option<i64>,
    edit: bool,
    exclude: Vec<String>,
    sort: String,
    desc: bool,
    lang: String,
    offset: i64,
    limit: i64,
}

impl Default for SearchQuery {
    fn default() -> Self {
        Self {
            accept: Vec::new(),
            accept_geometry: Vec::new(),
            text: String::new(),
            types: Vec::new(),
            geometries: Vec::new(),
            editor: None,
            tag: String::new(),
            from: None,
            to: None,
            rows_min: None,
            rows_max: None,
            edit: false,
            exclude: Vec::new(),
            sort: "title".to_owned(),
            desc: false,
            lang: "en".to_owned(),
            offset: 0,
            limit: DEFAULT_LIMIT,
        }
    }
}

/// A day written `YYYY-MM-DD`.
fn day(v: &str) -> Option<Date> {
    let mut parts = v.splitn(3, '-');
    let year = parts.next()?.parse().ok()?;
    let month = Month::try_from(parts.next()?.parse::<u8>().ok()?).ok()?;
    let day = parts.next()?.parse().ok()?;
    (v.len() == 10)
        .then(|| Date::from_calendar_date(year, month, day).ok())
        .flatten()
}

fn count(v: &str) -> Option<i64> {
    v.parse().ok().filter(|n| *n >= 0)
}

/// One more value of a repeated filter, among `known` values.
fn push(list: &mut Vec<String>, v: &str, known: impl Fn(&str) -> bool) -> Option<()> {
    if !known(v) || list.len() >= MANY_MAX {
        return None;
    }
    if !list.iter().any(|x| x == v) {
        list.push(v.to_owned());
    }
    Some(())
}

/// The search of a query string; None: a value it may not hold.
fn parse(raw: Option<&str>) -> Option<SearchQuery> {
    let mut q = SearchQuery::default();
    let url = reqwest::Url::parse(&format!("http://q/?{}", raw.unwrap_or_default())).ok()?;
    for (k, v) in url.query_pairs() {
        let v = v.trim();
        // An empty value is a filter left open.
        if v.is_empty() {
            continue;
        }
        match k.as_ref() {
            "q" => {
                if v.chars().count() > QUERY_MAX {
                    return None;
                }
                q.text = v.to_lowercase();
            }
            "accept" => push(&mut q.accept, v, |x| TYPES.contains(&x))?,
            "accept_geometry" => {
                push(&mut q.accept_geometry, v, |x| GEOMETRIES.contains(&x))?;
            }
            "type" => push(&mut q.types, v, |x| TYPES.contains(&x))?,
            "geometry" => push(&mut q.geometries, v, |x| GEOMETRIES.contains(&x))?,
            "exclude" => push(&mut q.exclude, v, source_id_ok)?,
            "editor" => q.editor = Some(v.parse().ok()?),
            "tag" => {
                if v.chars().count() > QUERY_MAX {
                    return None;
                }
                v.clone_into(&mut q.tag);
            }
            "from" => q.from = Some(day(v)?),
            "to" => q.to = Some(day(v)?),
            "rows_min" => q.rows_min = Some(count(v)?),
            "rows_max" => q.rows_max = Some(count(v)?),
            "capability" => {
                q.edit = match v {
                    "read" => false,
                    "edit" => true,
                    _ => return None,
                }
            }
            "sort" => {
                if !SORTS.contains(&v) {
                    return None;
                }
                v.clone_into(&mut q.sort);
            }
            "desc" => q.desc = v == "1",
            "lang" => {
                if v.len() != 2 || !v.bytes().all(|b| b.is_ascii_lowercase()) {
                    return None;
                }
                v.clone_into(&mut q.lang);
            }
            "offset" => q.offset = count(v).filter(|n| *n <= MAX_OFFSET)?,
            "limit" => q.limit = v.parse().ok().filter(|n| (1..=MAX_LIMIT).contains(n))?,
            _ => {}
        }
    }
    Some(q)
}

/// Who searches.
pub(crate) struct Caller {
    pub(crate) user: i64,
    /// Edits every source of the project (admin, root).
    pub(crate) admin: bool,
    /// Groups of readers the role is in.
    pub(crate) read_groups: Vec<String>,
    /// Groups of editors the role is in.
    pub(crate) edit_groups: Vec<String>,
}

impl Caller {
    pub(crate) fn new(user: i64, is_root: bool, role: Role) -> Self {
        let mut groups = Vec::new();
        for (needed, name) in [
            (Role::Member, "members"),
            (Role::Publisher, "publishers"),
            (Role::Admin, "admins"),
        ] {
            if role >= needed {
                groups.push(name.to_owned());
            }
        }
        let mut read_groups = vec!["public".to_owned()];
        read_groups.extend(groups.iter().cloned());
        Self {
            user,
            admin: is_root || role >= Role::Admin,
            read_groups,
            edit_groups: groups,
        }
    }
}

/// `{total, items}` of a search in `project`: the page asked of the matches
/// the filters keep.
async fn page(db: &PgPool, project: &str, c: &Caller, q: &SearchQuery) -> sqlx::Result<Value> {
    sqlx::query_scalar!(
        r#"with filtered as (
               select * from mapx_sources_matched($1, $2, $3, $4, $5, $6, $7, $8, $9) m
               where (cardinality($22::text[]) = 0 or m.type = any($22))
                 and (cardinality($23::text[]) = 0 or m.geometry && $23)
                 and (cardinality($10::text[]) = 0 or m.type = any($10))
                 and (cardinality($11::text[]) = 0 or m.geometry && $11)
                 and ($12::bigint is null or m.editor_id = $12)
                 and ($13 = '' or m.tags ? $13)
                 and ($14::date is null
                      or m.modified_at >= ($14::date)::timestamp at time zone 'UTC')
                 and ($15::date is null
                      or m.modified_at < ($15::date + 1)::timestamp at time zone 'UTC')
                 and ($16::bigint is null or m.rows >= $16)
                 and ($17::bigint is null or m.rows <= $17)
           ),
           page as (
               select f.*, row_number() over () as n
               from (select * from filtered f
                     order by case when $18 = 'modified' and not $19 then f.modified_at end
                                asc nulls last,
                              case when $18 = 'modified' and $19 then f.modified_at end
                                desc nulls last,
                              case when $18 = 'rows' and not $19 then f.rows end asc nulls last,
                              case when $18 = 'rows' and $19 then f.rows end desc nulls last,
                              case when $18 = 'title' and $19 then lower(f.title) end desc,
                              case when $18 = 'title' and $19 then f.source_id end desc,
                              lower(f.title), f.source_id
                     offset $20 limit $21) f
           )
           select jsonb_build_object(
               'total', (select count(*) from filtered),
               'items', coalesce((
                   select jsonb_agg(jsonb_build_object(
                       'id', p.source_id,
                       'type', p.type,
                       'title', p.titles,
                       'geometry', to_jsonb(p.geometry),
                       -- members see addresses (never the public), but of a hidden user
                       'editor', case when p.editor_id is not null then jsonb_build_object(
                           'id', p.editor_id,
                           'email', case when not u.is_hidden then u.email::text end) end,
                       'modifiedAt', to_char(p.modified_at at time zone 'UTC',
                                             'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                       'rows', p.rows,
                       'fields', p.fields,
                       'bytes', p.bytes,
                       'views', coalesce(d.views, 0),
                       'tags', p.tags,
                       'editable', p.can_edit) order by p.n)
                   from page p
                   left join users u on u.id = p.editor_id
                   left join source_uses d on d.project_id = $1 and d.source_id = p.source_id),
                   '[]'::jsonb)) as "found!""#,
        project,
        c.user,
        &c.read_groups,
        &c.edit_groups,
        c.admin,
        q.edit,
        &q.exclude,
        q.text,
        q.lang,
        &q.types,
        &q.geometries,
        q.editor,
        q.tag,
        q.from,
        q.to,
        q.rows_min,
        q.rows_max,
        q.sort,
        q.desc,
        q.offset,
        q.limit,
        &q.accept,
        &q.accept_geometry,
    )
    .fetch_one(db)
    .await
}

/// `{type, geometry, tag, editor}`: what the matches of the text hold in the
/// scope of the picker, whatever the filters of the user (the choice stays open); the 50 most frequent
/// tags and editors (but hidden users).
async fn facets(db: &PgPool, project: &str, c: &Caller, q: &SearchQuery) -> sqlx::Result<Value> {
    sqlx::query_scalar!(
        r#"with matched as (
               select * from mapx_sources_matched($1, $2, $3, $4, $5, $6, $7, $8, $9) m
               where (cardinality($10::text[]) = 0 or m.type = any($10))
                 and (cardinality($11::text[]) = 0 or m.geometry && $11)
           )
           select jsonb_build_object(
               'type', coalesce((
                   select jsonb_object_agg(t.type, t.n)
                   from (select m.type, count(*) as n from matched m group by m.type) t),
                   '{}'::jsonb),
               'geometry', coalesce((
                   select jsonb_object_agg(t.kind, t.n)
                   from (select g.kind, count(*) as n
                         from matched m cross join lateral unnest(m.geometry) g(kind)
                         group by g.kind) t), '{}'::jsonb),
               'tag', coalesce((
                   select jsonb_object_agg(t.tag, t.n)
                   from (select k.value as tag, count(*) as n
                         from matched m
                         cross join lateral jsonb_array_elements_text(m.tags) k
                         group by k.value
                         order by count(*) desc, k.value
                         limit 50) t), '{}'::jsonb),
               'editor', coalesce((
                   select jsonb_agg(jsonb_build_object(
                       'id', t.id, 'email', t.email, 'count', t.n) order by t.n desc, t.email)
                   from (select u.id, u.email::text as email, count(*) as n
                         from matched m
                         join users u on u.id = m.editor_id and not u.is_hidden
                         group by u.id, u.email
                         order by count(*) desc, u.email
                         limit 50) t), '[]'::jsonb)) as "found!""#,
        project,
        c.user,
        &c.read_groups,
        &c.edit_groups,
        c.admin,
        q.edit,
        &q.exclude,
        q.text,
        q.lang,
        &q.accept,
        &q.accept_geometry,
    )
    .fetch_one(db)
    .await
}

/// `{items, total, next, facets}` of a search in `project`.
async fn search(db: &PgPool, project: &str, c: &Caller, q: &SearchQuery) -> sqlx::Result<Value> {
    let (mut found, facets) = tokio::try_join!(page(db, project, c, q), facets(db, project, c, q))?;
    let end = q.offset + q.limit;
    let more = found["total"].as_i64().unwrap_or(0) > end;
    found["next"] = if more { json!(end) } else { Value::Null };
    found["facets"] = facets;
    Ok(found)
}

/// `GET /projects/{id}/sources/search` (see the module): `{items: [{id,
/// type, title, geometry, editor: {id, email} | null, modifiedAt, rows,
/// fields, bytes, views, tags, editable}], total, next, facets: {type,
/// geometry, tag, editor}}`. `next`: the offset of the next page, or null.
/// Callers are members at least, so addresses show (never to the public);
/// the address of a hidden user is null.
/// Facets count what the text matches in the scope (`accept`,
/// `accept_geometry`), whatever the filters of the user.
pub(crate) async fn handler(
    State(state): State<ProjectsState>,
    Path(project): Path<String>,
    RawQuery(raw): RawQuery,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let Some(q) = parse(raw.as_deref()) else {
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
    // Sources are for publishers to choose (legacy source picker); a member
    // finds the tables they edit.
    let needed = if q.edit {
        Role::Member
    } else {
        Role::Publisher
    };
    let role = match authz::require(user.as_ref(), role, needed) {
        Ok(r) => r,
        Err(r) => return personal(r.into_response()),
    };
    let Some(user) = user else {
        return personal(Refusal::SignInRequired.into_response());
    };
    let caller = Caller::new(user.id, user.is_root, role);
    match search(auth.db(), &project, &caller, &q).await {
        Ok(found) => personal(Json(found).into_response()),
        Err(e) => internal(&e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_defaults_and_repeated_filters() {
        assert_eq!(parse(None), Some(SearchQuery::default()));
        let q = parse(Some(
            "accept=vector&accept_geometry=unknown&q=%20To%20Remove&type=vector&type=cog&type=vector&geometry=polygon&editor=7\
             &from=2026-03-01&to=2026-03-31&rows_min=1&capability=edit&exclude=mx_a&sort=rows\
             &desc=1&lang=fr&offset=30&limit=10&tag=&other=1",
        ))
        .expect("query");
        assert_eq!(q.text, "to remove");
        assert_eq!(q.accept, ["vector"]);
        assert_eq!(q.accept_geometry, ["unknown"]);
        assert_eq!(q.types, ["vector", "cog"]);
        assert_eq!(q.geometries, ["polygon"]);
        assert_eq!(q.editor, Some(7));
        assert_eq!(q.from, day("2026-03-01"));
        assert_eq!(q.to.map(Date::day), Some(31));
        assert_eq!((q.rows_min, q.rows_max), (Some(1), None));
        assert!(q.edit && q.desc);
        assert_eq!(q.exclude, ["mx_a"]);
        assert_eq!((q.sort.as_str(), q.lang.as_str()), ("rows", "fr"));
        assert_eq!((q.offset, q.limit, q.tag.as_str()), (30, 10, ""));
    }

    #[test]
    fn days() {
        assert!(day("2026-02-28").is_some());
        for bad in ["2026-02-30", "2026-2-3", "26-02-03", "2026-13-01", "today"] {
            assert_eq!(day(bad), None, "{bad}");
        }
    }
}
