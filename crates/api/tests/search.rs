// SPDX-License-Identifier: GPL-3.0-or-later
//! Search of public views (docs/search.md) against a fake Meilisearch that
//! records what the API sends: the index holds public views of public
//! projects only, is built aside and swapped in, and a search reaches
//! Meilisearch with a bounded query and no filter syntax from the caller.

mod common;

use std::sync::{Arc, Mutex};

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{any, get, post};
use axum::{Json, Router};
use common::{get as api_get, project};
use mapx_api::search::{Search, index_all};
use mapx_api::{Config, router};
use serde_json::{Value, json};
use sqlx::PgPool;

#[derive(Clone, Default)]
struct Fake {
    calls: Arc<Mutex<Vec<(String, String, Value)>>>,
}

impl Fake {
    fn record(&self, method: &str, path: &str, body: Value) {
        self.calls
            .lock()
            .expect("calls")
            .push((method.to_owned(), path.to_owned(), body));
    }
    fn calls(&self) -> Vec<(String, String, Value)> {
        self.calls.lock().expect("calls").clone()
    }
}

async fn fake_meili() -> (String, Fake) {
    let fake = Fake::default();
    let app = Router::new()
        .route("/tasks/{id}", get(|| async { Json(json!({ "status": "succeeded" })) }))
        .route(
            "/indexes/{uid}",
            any(|State(f): State<Fake>, Path(uid): Path<String>, method: axum::http::Method| async move {
                f.record(method.as_str(), &format!("indexes/{uid}"), Value::Null);
                if method == axum::http::Method::GET {
                    (StatusCode::NOT_FOUND, Json(json!({ "code": "index_not_found" })))
                } else {
                    (StatusCode::ACCEPTED, Json(json!({ "taskUid": 1 })))
                }
            }),
        )
        .route(
            "/indexes",
            post(move |State(f): State<Fake>, Json(b): Json<Value>| async move {
                f.record("POST", "indexes", b);
                (StatusCode::ACCEPTED, Json(json!({ "taskUid": 1 })))
            }),
        )
        .route(
            "/indexes/{uid}/settings",
            any(|State(f): State<Fake>, Path(uid): Path<String>, Json(b): Json<Value>| async move {
                f.record("PATCH", &format!("indexes/{uid}/settings"), b);
                (StatusCode::ACCEPTED, Json(json!({ "taskUid": 1 })))
            }),
        )
        .route(
            "/indexes/{uid}/documents",
            post(|State(f): State<Fake>, Path(uid): Path<String>, Json(b): Json<Value>| async move {
                f.record("POST", &format!("indexes/{uid}/documents"), b);
                (StatusCode::ACCEPTED, Json(json!({ "taskUid": 1 })))
            }),
        )
        .route(
            "/swap-indexes",
            post(|State(f): State<Fake>, Json(b): Json<Value>| async move {
                f.record("POST", "swap-indexes", b);
                (StatusCode::ACCEPTED, Json(json!({ "taskUid": 1 })))
            }),
        )
        .route(
            "/indexes/{uid}/search",
            post(|State(f): State<Fake>, Path(uid): Path<String>, Json(b): Json<Value>| async move {
                f.record("POST", &format!("indexes/{uid}/search"), b);
                Json(json!({
                    "hits": [{ "id": "V_PUB", "type": "vt", "title": "Lakes", "abstract": "Alps",
                               "project_id": "P", "project_title": "World",
                               "_formatted": { "title": "\u{2}Lakes\u{3}", "abstract": "Alps" } }],
                    "estimatedTotalHits": 1,
                    "facetDistribution": { "type": { "vt": 1 } }
                }))
            }),
        )
        .with_state(fake.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let url = format!("http://{}/", listener.local_addr().expect("addr"));
    tokio::spawn(async move { axum::serve(listener, app).await.expect("serve") });
    (url, fake)
}

async fn view(db: &PgPool, id: &str, project: &str, readers: &[&str]) {
    sqlx::query!("insert into views (id, type) values ($1, 'vt')", id)
        .execute(db)
        .await
        .expect("view");
    let readers: Vec<String> = readers.iter().map(|s| (*s).to_owned()).collect();
    sqlx::query!(
        "insert into view_versions (view_id, type, project_id, readers, data) values ($1, 'vt', $2, $3::text[], $4)",
        id,
        project,
        &readers,
        json!({ "title": { "en": format!("Title {id}"), "fr": format!("Titre {id}") }, "abstract": { "en": "<b>Alps</b>" } })
    )
    .execute(db)
    .await
    .expect("version");
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_index_holds_public_views_of_public_projects_built_aside_then_swapped(db: PgPool) {
    project(&db, "P", true).await;
    project(&db, "Q", false).await;
    view(&db, "V_PUB", "P", &["public"]).await;
    view(&db, "V_MEMBERS", "P", &["members"]).await;
    view(&db, "V_PRIVATE_PROJECT", "Q", &["public"]).await;
    // A public raster view naming a data source (not a metadata one) as its metadata.
    sqlx::raw_sql(
        r#"insert into sources (id, type) values ('mx_secret', 'vector');
           insert into source_versions (source_id, type, data)
             values ('mx_secret', 'vector', '{"meta": {"text": {"title": {"en": "Secret"}}}}');
           insert into views (id, type) values ('V_RT', 'rt');
           insert into view_versions (view_id, type, project_id, readers, data)
             values ('V_RT', 'rt', 'P', '{public}', '{"source": {"metadataId": "mx_secret"}}');"#,
    )
    .execute(&db)
    .await
    .expect("raster");
    let (url, fake) = fake_meili().await;
    let search = Search::new(&url, "key").expect("search");
    assert_eq!(index_all(&db, &search).await.expect("index"), 2);
    let calls = fake.calls();
    let docs = |lang: &str| {
        calls
            .iter()
            .find(|(_, p, _)| p == &format!("indexes/views_{lang}_next/documents"))
            .map(|(_, _, b)| b.clone())
            .expect("documents")
    };
    let fr = docs("fr");
    let ids: Vec<&str> = fr
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|d| d["id"].as_str())
        .collect();
    assert_eq!(ids, ["V_PUB", "V_RT"]);
    assert_eq!(fr[0]["title"], "Titre V_PUB");
    // English when the language has no text; HTML as plain text.
    assert_eq!(fr[0]["abstract"], "Alps");
    // Every language built aside, then all swapped in one request.
    let swaps: Vec<&Value> = calls
        .iter()
        .filter(|(_, p, _)| p == "swap-indexes")
        .map(|(_, _, b)| b)
        .collect();
    assert_eq!(swaps.len(), 1);
    assert_eq!(swaps[0].as_array().map(Vec::len), Some(10));
    assert_eq!(
        swaps[0][0],
        json!({ "indexes": ["views_en", "views_en_next"] })
    );
    // A raster view naming a data source as its metadata: not indexed with it.
    assert_eq!(docs("en")[1]["source_title"], "");
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_search_is_bounded_and_marks_matches_without_markup(db: PgPool) {
    project(&db, "P", true).await;
    view(&db, "V_PUB", "P", &["public"]).await;
    let (url, fake) = fake_meili().await;
    let app = common::app_with_search(db.clone(), Search::new(&url, "key").expect("search"));
    let (status, body) = api_get(&app, "/search/views?q=lakes&lang=fr&type=vt&limit=5", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body,
        json!({ "hits": [{ "id": "V_PUB", "type": "vt", "title": "\u{2}Lakes\u{3}", "abstract": "Alps", "project": { "id": "P", "title": "World" } }],
                "total": 1, "types": { "vt": 1 } })
    );
    let (_, path, sent) = fake
        .calls()
        .into_iter()
        .find(|(_, p, _)| p.ends_with("/search"))
        .expect("search sent");
    assert_eq!(path, "indexes/views_fr/search");
    assert_eq!(sent["q"], "lakes");
    assert_eq!(sent["limit"], 5);
    assert_eq!(sent["filter"], "type = 'vt'");
    // Only known types and languages, bounded pages.
    for bad in ["type=x%27%20OR%201%3D1", "lang=xx", "limit=500", "limit=0"] {
        assert_eq!(
            api_get(&app, &format!("/search/views?{bad}"), None).await.0,
            StatusCode::BAD_REQUEST,
            "{bad}"
        );
    }
    // Revoked since the last rebuild: the index still has it, the answer does not.
    sqlx::query!("update projects set is_public = false where id = 'P'")
        .execute(&db)
        .await
        .expect("revoke");
    let (_, body) = api_get(&app, "/search/views?q=lakes", None).await;
    assert_eq!(body["hits"], json!([]));
    // Without search configured: 503.
    let none = router(Config::default());
    assert_eq!(
        api_get(&none, "/search/views?q=x", None).await.0,
        StatusCode::SERVICE_UNAVAILABLE
    );
}
