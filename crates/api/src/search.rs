// SPDX-License-Identifier: GPL-3.0-or-later
//! Search of public views (docs/search.md), legacy `search` module: one
//! Meilisearch index per interface language (`views_<lang>`), rebuilt from
//! the database by [`index_all`] (at start and on an interval), and
//! `GET /search/views` that queries it for the browser: Meilisearch and its
//! key stay private. Matches come back marked with the control characters
//! U+0002 / U+0003, never HTML, so a client cannot be handed markup.
//!
//! Indexed: views readable by the public (`readers` holds `public`) shown
//! in a public and active project (their own, importing them or shared to),
//! in the legacy document shape (`mapx_search_documents()`), as legacy
//! `getViewsPublicForSearchIndex`: aggregators query these fields.

use std::time::Duration;

use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde_json::{Value, json};
use sqlx::PgPool;

/// Interface languages (web/src/i18n/languages.ts): one index each.
pub const LANGUAGES: [&str; 10] = ["en", "fr", "es", "ru", "zh", "ar", "de", "bn", "fa", "ps"];
/// View types a search may filter on.
const TYPES: [&str; 8] = ["vt", "rt", "cc", "sm", "gj", "vp", "vr", "vz"];
const MAX_LIMIT: usize = 50;
/// Name of the search-only key given to aggregators.
const PUBLIC_KEY_NAME: &str = "mapx-public-search";
/// Highlight marks: control characters, never markup.
const MARK_START: &str = "\u{2}";
const MARK_END: &str = "\u{3}";

/// A Meilisearch server and its key.
#[derive(Clone)]
pub struct Search {
    base: reqwest::Url,
    key: String,
    http: reqwest::Client,
    /// Where aggregators reach the search (`MAPX_SEARCH_PUBLIC_URL`), with
    /// the search-only key; none: `/search/config` answers 503.
    public_url: Option<String>,
    /// The search-only key once found or made: one lookup, one creation.
    public_key: std::sync::Arc<tokio::sync::Mutex<Option<String>>>,
}

impl Search {
    /// `url` like `http://search:7700`.
    ///
    /// # Errors
    ///
    /// A URL that does not parse, or an HTTP client that cannot be built.
    pub fn new(url: &str, key: &str) -> Result<Self, String> {
        let base = reqwest::Url::parse(url).map_err(|e| format!("search url: {e}"))?;
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self {
            base,
            key: key.to_owned(),
            http,
            public_url: None,
            public_key: std::sync::Arc::default(),
        })
    }

    /// The public address of the search (legacy search host for aggregators).
    #[must_use]
    pub fn with_public_url(mut self, url: &str) -> Self {
        self.public_url = Some(url.trim_end_matches('/').to_owned());
        self
    }

    /// The search-only key of the view indexes (legacy `mwGetSearchKey`),
    /// created when missing; never the key the API holds.
    async fn public_key(&self) -> Result<String, String> {
        // Held while looking up or creating: concurrent first calls make one key.
        let mut cached = self.public_key.lock().await;
        if let Some(k) = cached.as_ref() {
            return Ok(k.clone());
        }
        let key = self.find_or_create_key().await?;
        *cached = Some(key.clone());
        Ok(key)
    }

    async fn find_or_create_key(&self) -> Result<String, String> {
        let find = |keys: &Value| {
            keys["results"]
                .as_array()
                .into_iter()
                .flatten()
                .find_map(|k| {
                    (k["name"] == PUBLIC_KEY_NAME
                        && k["actions"] == json!(["search"])
                        && k["indexes"] == json!(["views_*"]))
                    .then(|| k["key"].as_str().map(str::to_owned))
                    .flatten()
                })
        };
        if let Some(k) = find(
            &self
                .send(reqwest::Method::GET, "keys?limit=1000", None)
                .await?,
        ) {
            return Ok(k);
        }
        self.send(
            reqwest::Method::POST,
            "keys",
            Some(&json!({
                "name": PUBLIC_KEY_NAME,
                "description": "MapX public views search, search only (aggregators, docs/search.md)",
                "actions": ["search"],
                "indexes": ["views_*"],
                "expiresAt": null,
            })),
        )
        .await?;
        find(
            &self
                .send(reqwest::Method::GET, "keys?limit=1000", None)
                .await?,
        )
        .ok_or_else(|| "search key not created".into())
    }

    fn url(&self, path: &str) -> Result<reqwest::Url, String> {
        self.base.join(path).map_err(|e| e.to_string())
    }

    async fn send(
        &self,
        method: reqwest::Method,
        path: &str,
        body: Option<&Value>,
    ) -> Result<Value, String> {
        let mut req = self
            .http
            .request(method, self.url(path)?)
            .bearer_auth(&self.key);
        if let Some(b) = body {
            req = req
                .header(reqwest::header::CONTENT_TYPE, "application/json")
                .body(serde_json::to_vec(b).map_err(|e| e.to_string())?);
        }
        let res = req.send().await.map_err(|e| e.to_string())?;
        let status = res.status();
        let bytes = res.bytes().await.map_err(|e| e.to_string())?;
        let value: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        if status.is_success() {
            Ok(value)
        } else {
            Err(format!("search {path}: {status} {value}"))
        }
    }

    /// Waits for an enqueued task (at most a minute); its error, if it failed.
    async fn wait(&self, task: &Value) -> Result<(), String> {
        let Some(uid) = task["taskUid"].as_u64() else {
            return Err(format!("search: no task in {task}"));
        };
        for _ in 0..240 {
            let t = self
                .send(reqwest::Method::GET, &format!("tasks/{uid}"), None)
                .await?;
            match t["status"].as_str() {
                Some("succeeded") => return Ok(()),
                Some("failed" | "canceled") => {
                    return Err(format!("search task {uid}: {}", t["error"]));
                }
                _ => tokio::time::sleep(Duration::from_millis(250)).await,
            }
        }
        Err(format!("search task {uid}: timed out"))
    }
}

/// Text of an i18n object in `lang`, else English, else any language.
fn text(v: &Value, lang: &str) -> String {
    let pick = |k: &str| {
        v[k].as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    };
    pick(lang)
        .or_else(|| pick("en"))
        .or_else(|| {
            v.as_object().and_then(|o| {
                o.values()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .find(|s| !s.is_empty())
                    .map(str::to_owned)
            })
        })
        .unwrap_or_default()
}

/// Plain text of legacy HTML: tags dropped (a line break for `<br>` and
/// block ends), the common entities decoded.
pub(crate) fn plain(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut tag = String::new();
    let mut in_tag = false;
    let mut chars = html.chars().peekable();
    while let Some(c) = chars.next() {
        // A tag starts with a letter, `/` or `!`: `a < b` is text.
        let opens = c == '<'
            && chars
                .peek()
                .is_some_and(|n| n.is_ascii_alphabetic() || *n == '/' || *n == '!');
        match (in_tag, c) {
            (false, '<') if opens => {
                in_tag = true;
                tag.clear();
            }
            (true, '>') => {
                in_tag = false;
                let name: String = tag
                    .trim_start_matches('/')
                    .chars()
                    .take_while(char::is_ascii_alphanumeric)
                    .collect::<String>()
                    .to_ascii_lowercase();
                if matches!(
                    name.as_str(),
                    "br" | "p" | "div" | "li" | "tr" | "h1" | "h2" | "h3" | "h4"
                ) {
                    out.push('\n');
                }
            }
            (true, c) => tag.push(c),
            (false, c) => out.push(c),
        }
    }
    let out = out
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&");
    let lines: Vec<&str> = out
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    lines.join("\n")
}

/// Texts of a list of i18n objects in `lang` (empty strings kept: the
/// lists of project ids and titles stay aligned).
fn texts(v: &Value, lang: &str) -> Vec<String> {
    v.as_array()
        .into_iter()
        .flatten()
        .map(|o| text(o, lang))
        .collect()
}

/// The search document of one row of `mapx_search_documents()` in `lang`,
/// legacy `processDocuments`: the multilingual texts resolved and dropped,
/// descriptions as plain text, keywords trimmed and lower case, GEMET and
/// M49 labels added.
fn document(row: &Value, lang: &str) -> Value {
    let mut doc = row.as_object().cloned().unwrap_or_default();
    let ml = doc.remove("meta_multilingual").unwrap_or(Value::Null);
    for key in [
        "view_title",
        "view_abstract",
        "source_title",
        "source_abstract",
        "source_notes",
    ] {
        let t = text(&ml[key], lang);
        let t = if key == "view_title" || key == "source_title" {
            t
        } else {
            plain(&t)
        };
        doc.insert(key.into(), Value::String(t));
    }
    let take = |doc: &mut serde_json::Map<String, Value>, key: &str| {
        doc.remove(key).unwrap_or(Value::Null)
    };
    let gemet = take(&mut doc, "source_keywords_gemet_multilingual");
    let m49 = take(&mut doc, "source_keywords_m49_multilingual");
    let titles = take(&mut doc, "projects_title_multilingual");
    let descriptions = take(&mut doc, "projects_description_multilingual");
    let home = take(&mut doc, "project_title_multilingual");
    doc.insert(
        "source_keywords_gemet_label".into(),
        json!(texts(&gemet, lang)),
    );
    doc.insert("source_keywords_m49_label".into(), json!(texts(&m49, lang)));
    doc.insert("projects_title".into(), json!(texts(&titles, lang)));
    doc.insert(
        "projects_description".into(),
        json!(
            texts(&descriptions, lang)
                .iter()
                .map(|d| plain(d))
                .collect::<Vec<_>>()
        ),
    );
    doc.insert("project_title".into(), json!(text(&home, lang)));
    let keywords: Vec<String> = doc
        .get("source_keywords")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(|k| k.trim().to_lowercase())
        .filter(|k| !k.is_empty())
        .collect();
    doc.insert("source_keywords".into(), json!(keywords));
    Value::Object(doc)
}

/// The public views to index, in the legacy shape (multilingual).
async fn rows(db: &PgPool) -> sqlx::Result<Vec<Value>> {
    sqlx::query_scalar!(r#"select d as "row!" from mapx_search_documents() d"#)
        .fetch_all(db)
        .await
}

/// M49 and ISO3 names in `lang`, by code.
async fn place_names(
    db: &PgPool,
    lang: &str,
    codes: Option<&[String]>,
) -> sqlx::Result<Vec<(String, String)>> {
    let rows = sqlx::query!(
        r#"select code as "code!", name as "name!" from mapx_m49_names($1)
           where $2::text[] is null or code = any ($2)"#,
        lang,
        codes
    )
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(|r| (r.code, r.name)).collect())
}

/// Index settings, legacy `config.js`: what is searched (in order of
/// weight), filtered (facets, years, dates), ranked. No place synonyms
/// (legacy `generateLocaleSynonyms`): documents hold the codes and their
/// names already, and a code as a synonym turns words into countries ("can"
/// for Canada, "per" for Peru).
fn settings() -> Value {
    json!({
        "searchableAttributes": [
            "view_title", "view_abstract", "source_title", "source_abstract", "source_keywords",
            "source_keywords_m49", "source_keywords_gemet", "source_keywords_m49_label",
            "source_keywords_gemet_label", "source_notes", "project_title", "projects_title",
            "projects_description", "view_id", "project_id", "view_type"
        ],
        "filterableAttributes": [
            "view_type", "source_keywords", "source_keywords_m49", "source_keywords_gemet_label",
            "projects_id", "range_start_at_year", "range_end_at_year", "view_modified_at",
            "view_created_at", "source_start_at", "source_end_at", "source_released_at",
            "source_modified_at"
        ],
        "rankingRules": ["attribute", "exactness", "proximity", "words", "typo", "sort", "view_modified_at:asc"],
        "faceting": { "maxValuesPerFacet": 500 },
    })
}

/// Rebuilds every language index: into `mapx_staging_<lang>`, then swapped in,
/// so a search never meets a half-built index.
///
/// # Errors
///
/// The database or Meilisearch failing; the live indexes are left as they were.
pub async fn index_all(db: &PgPool, search: &Search) -> Result<usize, String> {
    // One rebuild at a time across API instances: they share the staging indexes.
    let mut lock = db.acquire().await.map_err(|e| e.to_string())?;
    let locked = sqlx::query_scalar!("select pg_try_advisory_lock(hashtext('mapx.search_index'))")
        .fetch_one(&mut *lock)
        .await
        .map_err(|e| e.to_string())?
        .unwrap_or(false);
    if !locked {
        return Err("another rebuild is running".into());
    }
    let built = stage_and_swap(db, search).await;
    let _ = sqlx::query_scalar!("select pg_advisory_unlock(hashtext('mapx.search_index'))")
        .fetch_one(&mut *lock)
        .await;
    built
}

/// Every language staged in `mapx_staging_<lang>`, then all swapped in one
/// request (all or none), then the old ones dropped.
async fn stage_and_swap(db: &PgPool, search: &Search) -> Result<usize, String> {
    let rows = rows(db).await.map_err(|e| e.to_string())?;
    let mut pairs = Vec::new();
    for lang in LANGUAGES {
        let live = format!("views_{lang}");
        // Outside `views_*`: the public search-only key never reaches a staging index.
        let next = format!("mapx_staging_{lang}");
        // A leftover of a failed run, or nothing.
        if let Ok(t) = search
            .send(reqwest::Method::DELETE, &format!("indexes/{next}"), None)
            .await
        {
            let _ = search.wait(&t).await;
        }
        let t = search
            .send(
                reqwest::Method::POST,
                "indexes",
                Some(&json!({ "uid": next, "primaryKey": "view_id" })),
            )
            .await?;
        search.wait(&t).await?;
        let t = search
            .send(
                reqwest::Method::PATCH,
                &format!("indexes/{next}/settings"),
                Some(&settings()),
            )
            .await?;
        search.wait(&t).await?;
        let docs: Vec<Value> = rows.iter().map(|r| document(r, lang)).collect();
        if !docs.is_empty() {
            let t = search
                .send(
                    reqwest::Method::POST,
                    &format!("indexes/{next}/documents"),
                    Some(&Value::Array(docs)),
                )
                .await?;
            search.wait(&t).await?;
        }
        // The live index may not exist yet: create it so the swap has two sides.
        if search
            .send(reqwest::Method::GET, &format!("indexes/{live}"), None)
            .await
            .is_err()
        {
            let t = search
                .send(
                    reqwest::Method::POST,
                    "indexes",
                    Some(&json!({ "uid": live, "primaryKey": "view_id" })),
                )
                .await?;
            search.wait(&t).await?;
        }
        pairs.push(json!({ "indexes": [live, next] }));
    }
    let t = search
        .send(
            reqwest::Method::POST,
            "swap-indexes",
            Some(&Value::Array(pairs)),
        )
        .await?;
    search.wait(&t).await?;
    for lang in LANGUAGES {
        if let Ok(t) = search
            .send(
                reqwest::Method::DELETE,
                &format!("indexes/mapx_staging_{lang}"),
                None,
            )
            .await
        {
            let _ = search.wait(&t).await;
        }
    }
    Ok(rows.len())
}

/// Indexes at start, then every `every`; failures are logged, the loop goes on.
pub fn spawn_indexer(db: PgPool, search: Search, every: Duration) {
    tokio::spawn(async move {
        loop {
            match index_all(&db, &search).await {
                Ok(n) => tracing::info!(views = n, "search index rebuilt"),
                Err(e) => tracing::warn!(error = %e, "search index not rebuilt"),
            }
            tokio::time::sleep(every).await;
        }
    });
}

/// Most values a filter of one kind may hold, and their length.
const MAX_VALUES: usize = 20;
const MAX_VALUE: usize = 100;

/// A search as asked: `q`, `lang`, `offset`, `limit`, and the filters,
/// repeated keys: `type` (any of them), `keyword`, `gemet`, `place` (each
/// one required), `from` and `to` (years the view's range overlaps).
#[derive(Default)]
struct SearchQuery {
    q: String,
    lang: String,
    offset: usize,
    limit: usize,
    types: Vec<String>,
    keywords: Vec<String>,
    gemet: Vec<String>,
    places: Vec<String>,
    from: Option<i32>,
    to: Option<i32>,
}

/// A place code: ISO3 or an M49 region (legacy keys).
fn is_place(v: &str) -> bool {
    (v.len() == 3 && v.chars().all(|c| c.is_ascii_uppercase()))
        || v.strip_prefix("m49_")
            .is_some_and(|n| n.len() == 3 && n.chars().all(|c| c.is_ascii_digit()))
}

/// The query from its pairs; `Err` with the error code of a bad one.
fn parse(pairs: Vec<(String, String)>) -> Result<SearchQuery, &'static str> {
    let mut q = SearchQuery {
        lang: "en".into(),
        limit: 20,
        ..SearchQuery::default()
    };
    let value = |v: String| -> Result<String, &'static str> {
        let v = v.trim().to_owned();
        // A backslash does not round-trip through Meilisearch filters: refused.
        if v.is_empty()
            || v.chars().count() > MAX_VALUE
            || v.chars().any(|c| c.is_control() || c == '\\')
        {
            return Err("bad_filter");
        }
        Ok(v)
    };
    let year = |v: &str| {
        v.parse::<i32>()
            .ok()
            .filter(|y| (0..=3000).contains(y))
            .ok_or("bad_year")
    };
    for (k, v) in pairs {
        match k.as_str() {
            "q" => q.q = v,
            "lang" if !v.is_empty() => q.lang = v,
            "offset" => q.offset = v.parse().map_err(|_| "bad_query")?,
            "limit" => q.limit = v.parse().map_err(|_| "bad_query")?,
            "type" if TYPES.contains(&v.as_str()) => q.types.push(v),
            "type" => return Err("bad_type"),
            "keyword" => q.keywords.push(value(v)?.to_lowercase()),
            "gemet" => q.gemet.push(value(v)?),
            "place" if is_place(&v) => q.places.push(v),
            "place" => return Err("bad_filter"),
            "from" => q.from = Some(year(&v)?),
            "to" => q.to = Some(year(&v)?),
            _ => {}
        }
    }
    if !LANGUAGES.contains(&q.lang.as_str()) {
        return Err("bad_language");
    }
    if let (Some(from), Some(to)) = (q.from, q.to)
        && from > to
    {
        return Err("bad_year");
    }
    if q.limit == 0 || q.limit > MAX_LIMIT || q.offset > 10_000 || q.q.chars().count() > 200 {
        return Err("bad_query");
    }
    if [&q.types, &q.keywords, &q.gemet, &q.places]
        .iter()
        .any(|l| l.len() > MAX_VALUES)
    {
        return Err("bad_filter");
    }
    Ok(q)
}

/// `attr = "value"`, its quotes escaped (legacy `_facet_filter_expression`;
/// values never hold a backslash, see `parse`).
fn equals(attr: &str, value: &str) -> Value {
    json!(format!("{attr} = \"{}\"", value.replace('"', "\\\"")))
}

/// The Meilisearch filter: types with OR, every other value with AND
/// (legacy facets), years overlapping the view's range (legacy slider).
fn filter(q: &SearchQuery) -> Value {
    let mut all = Vec::new();
    if !q.types.is_empty() {
        all.push(Value::Array(
            q.types.iter().map(|t| equals("view_type", t)).collect(),
        ));
    }
    all.extend(q.keywords.iter().map(|k| equals("source_keywords", k)));
    all.extend(
        q.gemet
            .iter()
            .map(|g| equals("source_keywords_gemet_label", g)),
    );
    all.extend(q.places.iter().map(|p| equals("source_keywords_m49", p)));
    if let Some(to) = q.to {
        all.push(json!(format!("range_start_at_year <= {to}")));
    }
    if let Some(from) = q.from {
        all.push(json!(format!("range_end_at_year >= {from}")));
    }
    if all.is_empty() {
        Value::Null
    } else {
        Value::Array(all)
    }
}

fn bad(code: &str) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": code }))).into_response()
}

/// The route state: Meilisearch, and the database that confirms each hit.
#[derive(Clone)]
struct SearchState {
    search: Option<Search>,
    db: Option<PgPool>,
}

/// The ids among `ids` still listed now (view readers, a public and active
/// project showing it): the index lags the database by up to one rebuild, a
/// revoked view must not show meanwhile.
async fn still_public(db: &PgPool, ids: &[String]) -> sqlx::Result<Vec<String>> {
    sqlx::query_scalar!(
        r#"select v.view_id as "id!" from views_current v
           where v.view_id = any ($1) and 'public' = any (v.readers)
             and cardinality(mapx_view_public_projects(v.view_id, v.project_id, v.data)) > 0"#,
        ids
    )
    .fetch_all(db)
    .await
}

/// Facets asked of Meilisearch, and their names in the answer.
const FACETS: [(&str, &str); 4] = [
    ("view_type", "types"),
    ("source_keywords", "keywords"),
    ("source_keywords_gemet_label", "gemet"),
    ("source_keywords_m49", "places"),
];

/// The Meilisearch query: marks as control characters, the description cropped.
fn request(q: &SearchQuery) -> Value {
    json!({
        "q": q.q,
        "offset": q.offset,
        "limit": q.limit,
        "filter": filter(q),
        "facets": FACETS.iter().map(|(attr, _)| attr).collect::<Vec<_>>(),
        "attributesToHighlight": ["view_title", "view_abstract"],
        "attributesToCrop": ["view_abstract"],
        "cropLength": 40,
        "highlightPreTag": MARK_START,
        "highlightPostTag": MARK_END,
    })
}

fn strings(v: &Value) -> Vec<Value> {
    v.as_array()
        .into_iter()
        .flatten()
        .filter(|s| s.is_string())
        .cloned()
        .collect()
}

/// One hit for the browser: the card of a view (marked title and
/// description, its project, keywords, GEMET terms, places, years).
fn hit(h: &Value) -> Value {
    let f = &h["_formatted"];
    // Its own project when public, else the first public project showing it.
    let ids = h["projects_id"].as_array().cloned().unwrap_or_default();
    let at = ids.iter().position(|p| *p == h["project_id"]);
    let project = match at {
        Some(i) => {
            json!({ "id": ids[i], "title": h["projects_title"][i].as_str().unwrap_or_default() })
        }
        None if ids.is_empty() => json!({ "id": h["project_id"], "title": h["project_title"] }),
        None => {
            json!({ "id": ids[0], "title": h["projects_title"][0].as_str().unwrap_or_default() })
        }
    };
    let years = match (
        h["range_start_at_year"].as_i64(),
        h["range_end_at_year"].as_i64(),
    ) {
        (Some(a), Some(b)) => json!([a, b]),
        _ => Value::Null,
    };
    json!({
        "id": h["view_id"],
        "type": h["view_type"],
        "title": f["view_title"].as_str().or(h["view_title"].as_str()).unwrap_or_default(),
        "abstract": f["view_abstract"].as_str().or(h["view_abstract"].as_str()).unwrap_or_default(),
        "project": project,
        "keywords": strings(&h["source_keywords"]),
        "gemet": strings(&h["source_keywords_gemet_label"]),
        "places": strings(&h["source_keywords_m49"]),
        "years": years,
    })
}

fn failed(status: StatusCode, e: &dyn std::fmt::Display) -> Response {
    tracing::warn!(error = %e, "search");
    (status, Json(json!({ "error": "search_failed" }))).into_response()
}

/// `GET /search/views`: `{hits, total, facets: {types, keywords, gemet,
/// places}, places: {code: name}}`, names of the places in hits and facets.
async fn search_views(
    State(state): State<SearchState>,
    Query(pairs): Query<Vec<(String, String)>>,
) -> Response {
    let (Some(search), Some(db)) = (state.search, state.db) else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "search_unavailable" })),
        )
            .into_response();
    };
    let q = match parse(pairs) {
        Ok(q) => q,
        Err(code) => return bad(code),
    };
    let found = match search
        .send(
            reqwest::Method::POST,
            &format!("indexes/views_{}/search", q.lang),
            Some(&request(&q)),
        )
        .await
    {
        Ok(v) => v,
        Err(e) => return failed(StatusCode::BAD_GATEWAY, &e),
    };
    let raw = found["hits"].as_array().cloned().unwrap_or_default();
    let ids: Vec<String> = raw
        .iter()
        .filter_map(|h| h["view_id"].as_str().map(str::to_owned))
        .collect();
    let public = match still_public(&db, &ids).await {
        Ok(p) => p,
        Err(e) => return failed(StatusCode::INTERNAL_SERVER_ERROR, &e),
    };
    let hits: Vec<Value> = raw
        .iter()
        .filter(|h| {
            h["view_id"]
                .as_str()
                .is_some_and(|id| public.iter().any(|p| p == id))
        })
        .map(hit)
        .collect();
    let mut facets = serde_json::Map::new();
    for (attr, name) in FACETS {
        facets.insert(name.into(), found["facetDistribution"][attr].clone());
    }
    let mut codes: Vec<String> = facets["places"]
        .as_object()
        .map(|o| o.keys().cloned().collect())
        .unwrap_or_default();
    codes.extend(
        hits.iter()
            .flat_map(|h| strings(&h["places"]))
            .filter_map(|c| c.as_str().map(str::to_owned)),
    );
    codes.sort();
    codes.dedup();
    let names = match place_names(&db, &q.lang, Some(&codes)).await {
        Ok(n) => n,
        Err(e) => return failed(StatusCode::INTERNAL_SERVER_ERROR, &e),
    };
    let places: serde_json::Map<String, Value> = names
        .into_iter()
        .map(|(c, n)| (c, Value::String(n)))
        .collect();
    Json(json!({
        "hits": hits,
        "total": found["estimatedTotalHits"].as_u64().unwrap_or(0),
        // Where the next page starts: after every hit Meilisearch gave, those
        // left out as revoked included (`hits` may be shorter).
        "next": q.offset + raw.len(),
        "facets": facets,
        "places": places,
    }))
    .into_response()
}

/// `GET /search/config` (legacy "Get search API key and configuration"):
/// the public address of the search, its search-only key, the index name
/// pattern and the languages, for aggregators querying Meilisearch directly.
async fn search_config(State(state): State<SearchState>) -> Response {
    let unavailable = || {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "search_unavailable" })),
        )
            .into_response()
    };
    let Some(search) = state.search else {
        return unavailable();
    };
    let Some(url) = search.public_url.clone() else {
        return unavailable();
    };
    match search.public_key().await {
        Ok(key) => Json(json!({
            "url": url,
            "key": key,
            "index": "views_{language}",
            "languages": LANGUAGES,
            "primaryKey": "view_id",
        }))
        .into_response(),
        Err(e) => failed(StatusCode::BAD_GATEWAY, &e),
    }
}

/// `db`: the database that confirms each hit (without it, `/search` answers 503).
pub fn routes(search: Option<Search>, db: Option<PgPool>) -> Router {
    Router::new()
        .route("/search/views", get(search_views))
        .route("/search/config", get(search_config))
        .with_state(SearchState { search, db })
}

/// Debug without the key.
impl std::fmt::Debug for Search {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Search")
            .field("base", &self.base.as_str())
            .finish_non_exhaustive()
    }
}

#[cfg(test)]
mod tests {
    use super::{document, plain, text};
    use serde_json::json;

    #[test]
    fn legacy_html_becomes_plain_text() {
        assert_eq!(
            plain("Regional.<br><b>A subset</b> (<a href=\"x\">here</a>) &amp; more"),
            "Regional.\nA subset (here) & more"
        );
        assert_eq!(plain("a < b"), "a < b");
    }

    #[test]
    fn a_document_takes_the_language_then_english() {
        assert_eq!(text(&json!({ "en": "Lakes", "fr": "Lacs" }), "fr"), "Lacs");
        assert_eq!(text(&json!({ "en": "Lakes", "fr": " " }), "fr"), "Lakes");
        assert_eq!(text(&json!({ "it": "Laghi" }), "fr"), "Laghi");
        let row = json!({ "view_id": "V", "view_type": "vt", "project_id": "P", "view_modified_at": 5,
                          "meta_multilingual": { "view_title": { "en": "Lakes" }, "view_abstract": { "en": "<p>Alps</p>" },
                                                 "source_title": { "en": "Source" } },
                          "projects_id": ["P"], "projects_title_multilingual": [{ "en": "World", "fr": "Monde" }],
                          "projects_description_multilingual": [{}], "project_title_multilingual": { "en": "World" },
                          "source_keywords": [" Water ", 3],
                          "source_keywords_gemet_multilingual": [{ "id": 7, "en": "lake", "fr": "lac" }],
                          "source_keywords_m49_multilingual": [{ "id": "CHE", "en": "Switzerland" }] });
        assert_eq!(
            document(&row, "fr"),
            json!({ "view_id": "V", "view_type": "vt", "project_id": "P", "view_modified_at": 5,
                    "view_title": "Lakes", "view_abstract": "Alps", "source_title": "Source", "source_abstract": "", "source_notes": "",
                    "projects_id": ["P"], "projects_title": ["Monde"], "projects_description": [""], "project_title": "World",
                    "source_keywords": ["water"], "source_keywords_gemet_label": ["lac"], "source_keywords_m49_label": ["Switzerland"] })
        );
    }
}
