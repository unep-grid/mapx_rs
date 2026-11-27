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
        // Keys: an admin key only, until the API adds the search-only one.
        .route(
            "/keys",
            get(|State(f): State<Fake>| async move {
                let made = f.calls().iter().any(|(m, p, _)| m == "POST" && p == "keys");
                let mut results = vec![json!({ "name": "Default Admin API Key", "key": "admin-secret", "actions": ["*"], "indexes": ["*"] })];
                if made {
                    results.push(json!({ "name": "mapx-public-search", "key": "search-only", "actions": ["search"], "indexes": ["views_*"] }));
                }
                Json(json!({ "results": results }))
            })
            .post(|State(f): State<Fake>, Json(b): Json<Value>| async move {
                f.record("POST", "keys", b);
                (StatusCode::CREATED, Json(json!({ "key": "search-only" })))
            }),
        )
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
                    "hits": [{ "view_id": "V_PUB", "view_type": "vt", "view_title": "Lakes", "view_abstract": "Alps",
                               "project_id": "P", "project_title": "World",
                               "source_keywords": ["water"], "source_keywords_gemet_label": ["lake"],
                               "source_keywords_m49": ["CHE", "m49_150"],
                               "range_start_at_year": 2010, "range_end_at_year": 2022,
                               "_formatted": { "view_title": "\u{2}Lakes\u{3}", "view_abstract": "Alps" } }],
                    "estimatedTotalHits": 1,
                    "facetDistribution": {
                        "view_type": { "vt": 1 },
                        "source_keywords": { "water": 1 },
                        "source_keywords_gemet_label": { "lake": 1 },
                        "source_keywords_m49": { "CHE": 1, "m49_150": 1 }
                    }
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
    // Public, from a private project, shared into a public one (legacy `data.projects`): listed there.
    view(&db, "V_SHARED", "Q", &["public"]).await;
    sqlx::query!("update view_versions set data = data || '{\"projects\": [\"P\"]}' where view_id = 'V_SHARED'")
        .execute(&db)
        .await
        .expect("shared");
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
    assert_eq!(index_all(&db, &search).await.expect("index"), 3);
    let calls = fake.calls();
    let docs = |lang: &str| {
        calls
            .iter()
            .find(|(_, p, _)| p == &format!("indexes/mapx_staging_{lang}/documents"))
            .map(|(_, _, b)| b.clone())
            .expect("documents")
    };
    let fr = docs("fr");
    let ids: Vec<&str> = fr
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|d| d["view_id"].as_str())
        .collect();
    assert_eq!(ids, ["V_PUB", "V_RT", "V_SHARED"]);
    // The legacy document fields, texts in the language of the index.
    assert_eq!(fr[0]["view_title"], "Titre V_PUB");
    // English when the language has no text; HTML as plain text.
    assert_eq!(fr[0]["view_abstract"], "Alps");
    assert_eq!(fr[0]["projects_id"], json!(["P"]));
    assert_eq!(fr[2]["projects_id"], json!(["P"]));
    // Its own project is private: never named in the public index.
    sqlx::query!("update projects set title = '{\"en\": \"Secret project\"}' where id = 'Q'")
        .execute(&db)
        .await
        .expect("title");
    let row = sqlx::query_scalar!(
        r#"select d as "d!" from mapx_search_documents() d where d ->> 'view_id' = 'V_SHARED'"#
    )
    .fetch_one(&db)
    .await
    .expect("document");
    assert!(!row.to_string().contains("Secret project"));
    assert!(fr[0].get("meta_multilingual").is_none());
    // Legacy settings: primary key, filters for the facets and the years.
    let created = calls
        .iter()
        .find(|(_, p, b)| p == "indexes" && b["uid"] == "mapx_staging_fr")
        .expect("created");
    assert_eq!(created.2["primaryKey"], "view_id");
    let settings = calls
        .iter()
        .find(|(_, p, _)| p == "indexes/mapx_staging_fr/settings")
        .map(|(_, _, b)| b.clone())
        .expect("settings");
    for key in [
        "view_type",
        "source_keywords",
        "source_keywords_gemet_label",
        "source_keywords_m49",
        "range_start_at_year",
        "range_end_at_year",
        "projects_id",
    ] {
        assert!(
            settings["filterableAttributes"]
                .as_array()
                .expect("filterable")
                .contains(&json!(key)),
            "{key}"
        );
    }
    // No code synonyms: "can" or "per" never stand for Canada or Peru (the
    // documents hold the codes and their names already).
    assert!(settings.get("synonyms").is_none());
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
        json!({ "indexes": ["views_en", "mapx_staging_en"] })
    );
    // A raster view naming a data source as its metadata: not indexed with it.
    assert_eq!(docs("en")[1]["source_title"], "");
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_search_is_bounded_and_marks_matches_without_markup(db: PgPool) {
    project(&db, "P", true).await;
    view(&db, "V_PUB", "P", &["public"]).await;
    sqlx::raw_sql("insert into translations (id, language, value) values ('CHE', 'en', 'Switzerland'), ('CHE', 'fr', 'Suisse'), ('m49_150', 'en', 'Europe')")
        .execute(&db)
        .await
        .expect("names");
    let (url, fake) = fake_meili().await;
    let app = common::app_with_search(db.clone(), Search::new(&url, "key").expect("search"));
    let (status, body) = api_get(
        &app,
        "/search/views?q=lakes&lang=fr&type=vt&type=rt&keyword=water&keyword=a%22b&gemet=lake&place=CHE&from=2000&to=2015&limit=5",
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body["hits"],
        json!([{ "id": "V_PUB", "type": "vt", "title": "\u{2}Lakes\u{3}", "abstract": "Alps", "project": { "id": "P", "title": "World" },
                 "keywords": ["water"], "gemet": ["lake"], "places": ["CHE", "m49_150"], "years": [2010, 2022] }])
    );
    assert_eq!(body["total"], 1);
    // The next page starts after the hits Meilisearch gave, revoked ones included.
    assert_eq!(body["next"], 1);
    assert_eq!(
        body["facets"],
        json!({ "types": { "vt": 1 }, "keywords": { "water": 1 }, "gemet": { "lake": 1 }, "places": { "CHE": 1, "m49_150": 1 } })
    );
    // Names of the places, in the language (the dictionary).
    assert_eq!(body["places"]["CHE"], "Suisse");
    let (_, path, sent) = fake
        .calls()
        .into_iter()
        .find(|(_, p, _)| p.ends_with("/search"))
        .expect("search sent");
    assert_eq!(path, "indexes/views_fr/search");
    assert_eq!(sent["q"], "lakes");
    assert_eq!(sent["limit"], 5);
    // Values quoted and escaped (legacy), facets with AND, types with OR, years overlapping.
    assert_eq!(
        sent["filter"],
        json!([
            ["view_type = \"vt\"", "view_type = \"rt\""],
            "source_keywords = \"water\"",
            "source_keywords = \"a\\\"b\"",
            "source_keywords_gemet_label = \"lake\"",
            "source_keywords_m49 = \"CHE\"",
            "range_start_at_year <= 2015",
            "range_end_at_year >= 2000"
        ])
    );
    assert_eq!(
        sent["facets"],
        json!([
            "view_type",
            "source_keywords",
            "source_keywords_gemet_label",
            "source_keywords_m49"
        ])
    );
    // Only known types and languages, bounded pages and values.
    for bad in [
        "type=x%27%20OR%201%3D1",
        "lang=xx",
        "limit=500",
        "limit=0",
        "from=abc",
        "place=not%20a%20code",
        "keyword=%01",
        // A backslash would not round-trip through the filter syntax.
        "keyword=a%5Cb",
        "from=2020&to=2000",
    ] {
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

#[sqlx::test(migrations = "../../migrations")]
async fn the_public_search_key_is_search_only_and_given_with_its_configuration(db: PgPool) {
    let (url, fake) = fake_meili().await;
    let search = Search::new(&url, "key")
        .expect("search")
        .with_public_url("http://search.example");
    let app = common::app_with_search(db.clone(), search);
    let (status, body) = api_get(&app, "/search/config", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["url"], "http://search.example");
    assert_eq!(body["key"], "search-only");
    assert_eq!(body["index"], "views_{language}");
    assert_eq!(body["languages"].as_array().map(Vec::len), Some(10));
    // Created once, for search only, on the view indexes only; never the admin key.
    let made: Vec<Value> = fake
        .calls()
        .into_iter()
        .filter(|(m, p, _)| m == "POST" && p == "keys")
        .map(|(_, _, b)| b)
        .collect();
    assert_eq!(made.len(), 1);
    assert_eq!(made[0]["actions"], json!(["search"]));
    assert_eq!(made[0]["indexes"], json!(["views_*"]));
    assert!(!body.to_string().contains("admin-secret"));
    let _ = api_get(&app, "/search/config", None).await;
    assert_eq!(
        fake.calls()
            .iter()
            .filter(|(m, p, _)| m == "POST" && p == "keys")
            .count(),
        1
    );
    // Without a public address: no configuration to give.
    let app = common::app_with_search(db, Search::new(&url, "key").expect("search"));
    assert_eq!(
        api_get(&app, "/search/config", None).await.0,
        StatusCode::SERVICE_UNAVAILABLE
    );
}
