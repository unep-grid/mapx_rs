// SPDX-License-Identifier: GPL-3.0-or-later
//! Search of public views (docs/search.md), legacy `search` module: one
//! Meilisearch index per interface language (`views_<lang>`), rebuilt from
//! the database by [`index_all`] (at start and on an interval), and
//! `GET /search/views` that queries it for the browser: Meilisearch and its
//! key stay private. Matches come back marked with the control characters
//! U+0002 / U+0003, never HTML, so a client cannot be handed markup.
//!
//! Indexed: views readable by the public (`readers` holds `public`) whose
//! project is public and active, as legacy `getViewsPublicForSearchIndex`.

use std::time::Duration;

use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgPool;

/// Interface languages (web/src/i18n/languages.ts): one index each.
pub const LANGUAGES: [&str; 10] = ["en", "fr", "es", "ru", "zh", "ar", "de", "bn", "fa", "ps"];
/// View types a search may filter on.
const TYPES: [&str; 5] = ["vt", "rt", "cc", "sm", "gj"];
const MAX_LIMIT: usize = 50;
/// Highlight marks: control characters, never markup.
const MARK_START: &str = "\u{2}";
const MARK_END: &str = "\u{3}";

/// A Meilisearch server and its key.
#[derive(Clone)]
pub struct Search {
    base: reqwest::Url,
    key: String,
    http: reqwest::Client,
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
        })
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

/// The search document of one view row in `lang`.
fn document(row: &Value, lang: &str) -> Value {
    let meta = &row["meta"];
    let keywords: Vec<&str> = meta["text"]["keywords"]["keys"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    json!({
        "id": row["id"],
        "type": row["type"],
        "title": text(&row["data"]["title"], lang),
        "abstract": plain(&text(&row["data"]["abstract"], lang)),
        "source_title": text(&meta["text"]["title"], lang),
        "source_abstract": plain(&text(&meta["text"]["abstract"], lang)),
        "keywords": keywords,
        "project_id": row["project_id"],
        "project_title": text(&row["project_title"], lang),
        "modified_at": row["modified_at"],
    })
}

/// The public views to index, one JSON row each.
async fn rows(db: &PgPool) -> sqlx::Result<Vec<Value>> {
    sqlx::query_scalar!(
        r#"select jsonb_build_object(
                   'id', v.view_id, 'type', v.type, 'data', v.data #- '{attribute,table}',
                   'project_id', p.id, 'project_title', p.title,
                   'modified_at', coalesce(extract(epoch from v.modified_at)::bigint, 0),
                   'meta', (select s.data -> 'meta' from sources_current s
                            where s.source_id = case when v.type = 'vt' then v.data #>> '{source,layerInfo,name}'
                                                     when v.type in ('rt', 'cc') and s.type = 'external' then v.data #>> '{source,metadataId}' end))
                  as "row!"
           from views_current v
           join projects p on p.id = v.project_id
           where 'public' = any (v.readers) and p.is_public and p.is_active
           order by v.view_id"#
    )
    .fetch_all(db)
    .await
}

/// Index settings: what is searched (in order of weight), filtered, sorted.
fn settings() -> Value {
    json!({
        "searchableAttributes": ["title", "abstract", "source_title", "source_abstract", "keywords", "project_title", "id"],
        "filterableAttributes": ["type", "project_id"],
        "sortableAttributes": ["modified_at"],
        "displayedAttributes": ["id", "type", "title", "abstract", "project_id", "project_title", "modified_at"],
    })
}

/// Rebuilds every language index: into `views_<lang>_next`, then swapped in,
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

/// Every language staged in `views_<lang>_next`, then all swapped in one
/// request (all or none), then the old ones dropped.
async fn stage_and_swap(db: &PgPool, search: &Search) -> Result<usize, String> {
    let rows = rows(db).await.map_err(|e| e.to_string())?;
    let mut pairs = Vec::new();
    for lang in LANGUAGES {
        let live = format!("views_{lang}");
        let next = format!("views_{lang}_next");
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
                Some(&json!({ "uid": next, "primaryKey": "id" })),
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
                    Some(&json!({ "uid": live, "primaryKey": "id" })),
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
                &format!("indexes/views_{lang}_next"),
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

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(default)]
    q: String,
    #[serde(default)]
    lang: String,
    #[serde(default, rename = "type")]
    kind: String,
    #[serde(default)]
    offset: usize,
    limit: Option<usize>,
}

fn bad(code: &str) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": code }))).into_response()
}

/// `{hits: [{id, type, title, abstract, project: {id, title}}], total, types}`:
/// `title` and `abstract` carry the highlight marks; `abstract` is cropped
/// around the matches; `types` counts the matches by view type.
/// The route state: Meilisearch, and the database that confirms each hit.
#[derive(Clone)]
struct SearchState {
    search: Option<Search>,
    db: Option<PgPool>,
}

/// The ids among `ids` still public now (view readers, project public and
/// active): the index lags the database by up to one rebuild, a revoked
/// view must not show meanwhile.
async fn still_public(db: &PgPool, ids: &[String]) -> sqlx::Result<Vec<String>> {
    sqlx::query_scalar!(
        r#"select v.view_id as "id!" from views_current v
           join projects p on p.id = v.project_id
           where v.view_id = any ($1) and 'public' = any (v.readers) and p.is_public and p.is_active"#,
        ids
    )
    .fetch_all(db)
    .await
}

/// The Meilisearch query: marks as control characters, the description cropped.
fn request(q: &str, offset: usize, limit: usize, filter: &Value) -> Value {
    json!({
        "q": q,
        "offset": offset,
        "limit": limit,
        "filter": filter,
        "facets": ["type"],
        "attributesToHighlight": ["title", "abstract"],
        "attributesToCrop": ["abstract"],
        "cropLength": 40,
        "highlightPreTag": MARK_START,
        "highlightPostTag": MARK_END,
    })
}

async fn search_views(State(state): State<SearchState>, Query(q): Query<SearchQuery>) -> Response {
    let (Some(search), Some(db)) = (state.search, state.db) else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "search_unavailable" })),
        )
            .into_response();
    };
    let lang = if q.lang.is_empty() {
        "en"
    } else {
        q.lang.as_str()
    };
    if !LANGUAGES.contains(&lang) {
        return bad("bad_language");
    }
    let limit = q.limit.unwrap_or(20);
    if limit == 0 || limit > MAX_LIMIT || q.offset > 10_000 || q.q.chars().count() > 200 {
        return bad("bad_query");
    }
    // Only a known type reaches the filter: no filter syntax from the caller.
    let filter = if q.kind.is_empty() {
        Value::Null
    } else if TYPES.contains(&q.kind.as_str()) {
        json!(format!("type = '{}'", q.kind))
    } else {
        return bad("bad_type");
    };
    let body = request(&q.q, q.offset, limit, &filter);
    let found = match search
        .send(
            reqwest::Method::POST,
            &format!("indexes/views_{lang}/search"),
            Some(&body),
        )
        .await
    {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!(error = %e, "search");
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": "search_failed" })),
            )
                .into_response();
        }
    };
    let ids: Vec<String> = found["hits"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|h| h["id"].as_str().map(str::to_owned))
        .collect();
    let public = match still_public(&db, &ids).await {
        Ok(p) => p,
        Err(e) => {
            tracing::warn!(error = %e, "search");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "search_failed" })),
            )
                .into_response();
        }
    };
    let hits: Vec<Value> = found["hits"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|h| {
            h["id"]
                .as_str()
                .is_some_and(|id| public.iter().any(|p| p == id))
        })
        .map(|h| {
            let f = &h["_formatted"];
            json!({
                "id": h["id"],
                "type": h["type"],
                "title": f["title"].as_str().or(h["title"].as_str()).unwrap_or_default(),
                "abstract": f["abstract"].as_str().or(h["abstract"].as_str()).unwrap_or_default(),
                "project": { "id": h["project_id"], "title": h["project_title"] },
            })
        })
        .collect();
    Json(json!({
        "hits": hits,
        "total": found["estimatedTotalHits"].as_u64().unwrap_or(0),
        "types": found["facetDistribution"]["type"],
    }))
    .into_response()
}

/// `db`: the database that confirms each hit (without it, `/search` answers 503).
pub fn routes(search: Option<Search>, db: Option<PgPool>) -> Router {
    Router::new()
        .route("/search/views", get(search_views))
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
        let row = json!({ "id": "V", "type": "vt", "data": { "title": { "en": "Lakes" }, "abstract": { "en": "<p>Alps</p>" } },
                          "project_id": "P", "project_title": { "en": "World" }, "modified_at": 5,
                          "meta": { "text": { "title": { "en": "Source" }, "keywords": { "keys": ["water", 3] } } } });
        assert_eq!(
            document(&row, "fr"),
            json!({ "id": "V", "type": "vt", "title": "Lakes", "abstract": "Alps", "source_title": "Source", "source_abstract": "",
                    "keywords": ["water"], "project_id": "P", "project_title": "World", "modified_at": 5 })
        );
    }
}
