// SPDX-License-Identifier: GPL-3.0-or-later
//! `/s3` proxy against a local stand-in for the MapX store.

use std::sync::{Arc, Mutex};

use axum::Router;
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use http_body_util::BodyExt;
use mapx_api::{Config, router, s3::S3Proxy};
use tower::ServiceExt;

/// What the store saw: method, path and query, headers.
type Seen = Arc<Mutex<Vec<(Method, String, HeaderMap)>>>;

async fn store(State(seen): State<Seen>, req: Request) -> Response {
    let target = req
        .uri()
        .path_and_query()
        .map(ToString::to_string)
        .unwrap_or_default();
    seen.lock()
        .expect("lock")
        .push((req.method().clone(), target, req.headers().clone()));
    let authorised = req
        .headers()
        .get(header::AUTHORIZATION)
        .is_some_and(|v| v == "AWS all_users:");
    if !authorised {
        return (
            StatusCode::FOUND,
            [(header::LOCATION, "https://elsewhere.example/")],
        )
            .into_response();
    }
    match req.uri().path() {
        "/mapx/layers/a.pmtiles" if req.headers().contains_key(header::RANGE) => (
            StatusCode::PARTIAL_CONTENT,
            [
                (header::CONTENT_TYPE, "application/x-protomaps"),
                (header::CONTENT_RANGE, "bytes 0-3/10"),
                (header::ACCEPT_RANGES, "bytes"),
                (header::ETAG, "\"e1\""),
                (header::CACHE_CONTROL, "no-cache,no-store"),
                (header::SET_COOKIE, "s=1"),
            ],
            "0123",
        )
            .into_response(),
        "/mapx/layers/a.pmtiles" => (
            StatusCode::OK,
            [(header::CONTENT_TYPE, "application/x-protomaps")],
            "0123456789",
        )
            .into_response(),
        "/mapx/layers/moved" => (
            StatusCode::FOUND,
            [(header::LOCATION, "http://169.254.169.254/")],
        )
            .into_response(),
        "/mapx/layers/denied" => StatusCode::FORBIDDEN.into_response(),
        _ => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn start_store() -> (String, Seen) {
    let seen: Seen = Arc::default();
    let app = Router::new().fallback(store).with_state(seen.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let addr = listener.local_addr().expect("addr");
    tokio::spawn(async move { axum::serve(listener, app).await.expect("serve") });
    (format!("http://{addr}/mapx"), seen)
}

async fn api() -> (Router, Seen) {
    let (base, seen) = start_store().await;
    let proxy = S3Proxy::new(&base).expect("proxy");
    (router(Config { s3: Some(proxy) }), seen)
}

async fn send(app: &Router, req: axum::http::request::Builder) -> (StatusCode, HeaderMap, Vec<u8>) {
    let res = app
        .clone()
        .oneshot(req.body(Body::empty()).expect("request"))
        .await
        .expect("response");
    let (parts, body) = res.into_parts();
    (
        parts.status,
        parts.headers,
        body.collect().await.expect("body").to_bytes().to_vec(),
    )
}

#[tokio::test]
async fn range_request_reaches_the_store_with_the_public_header() {
    let (app, seen) = api().await;
    let (status, headers, body) = send(
        &app,
        axum::http::Request::get("/s3/layers/a.pmtiles?x-id=1")
            .header(header::RANGE, "bytes=0-3")
            .header(header::COOKIE, "session=secret")
            .header(header::AUTHORIZATION, "Bearer user-token"),
    )
    .await;
    assert_eq!(status, StatusCode::PARTIAL_CONTENT);
    assert_eq!(body, b"0123");
    assert_eq!(headers[header::CONTENT_RANGE], "bytes 0-3/10");
    assert_eq!(headers[header::ETAG], "\"e1\"");
    assert_eq!(headers[header::CACHE_CONTROL], "public, max-age=3600");
    assert_eq!(headers[header::ACCESS_CONTROL_ALLOW_ORIGIN], "*");
    assert!(
        headers[header::ACCESS_CONTROL_EXPOSE_HEADERS]
            .to_str()
            .expect("ascii")
            .contains("content-range")
    );
    assert!(!headers.contains_key(header::SET_COOKIE));

    let seen = seen.lock().expect("lock");
    let (method, target, sent) = &seen[0];
    assert_eq!(method, Method::GET);
    assert_eq!(target, "/mapx/layers/a.pmtiles", "query dropped");
    assert_eq!(
        sent[header::AUTHORIZATION],
        "AWS all_users:",
        "client authorization replaced"
    );
    assert_eq!(sent[header::RANGE], "bytes=0-3");
    assert!(!sent.contains_key(header::COOKIE));
}

#[tokio::test]
async fn head_is_sent_as_head_without_a_body() {
    let (app, seen) = api().await;
    let (status, _, body) = send(&app, axum::http::Request::head("/s3/layers/a.pmtiles")).await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.is_empty());
    assert_eq!(seen.lock().expect("lock")[0].0, Method::HEAD);
}

#[tokio::test]
async fn store_errors_and_redirects_do_not_leak() {
    let (app, _) = api().await;
    let status = |p: &'static str| {
        let app = app.clone();
        async move { send(&app, axum::http::Request::get(p)).await.0 }
    };
    assert_eq!(status("/s3/layers/missing").await, StatusCode::NOT_FOUND);
    assert_eq!(
        status("/s3/layers/moved").await,
        StatusCode::BAD_GATEWAY,
        "redirect not followed"
    );
    assert_eq!(status("/s3/layers/denied").await, StatusCode::BAD_GATEWAY);
}

#[tokio::test]
async fn paths_outside_the_published_prefixes_never_reach_the_store() {
    let (app, seen) = api().await;
    for (path, expected) in [
        ("/s3/users/a", StatusCode::FORBIDDEN),
        ("/s3/layers", StatusCode::FORBIDDEN),
        ("/s3/layers/%2e%2e/users/a", StatusCode::BAD_REQUEST),
        ("/s3/layers//a", StatusCode::BAD_REQUEST),
    ] {
        assert_eq!(
            send(&app, axum::http::Request::get(path)).await.0,
            expected,
            "{path}"
        );
    }
    assert!(seen.lock().expect("lock").is_empty());
}

#[tokio::test]
async fn preflight_allows_range_reads_from_any_origin() {
    let (app, seen) = api().await;
    let (status, headers, _) = send(
        &app,
        axum::http::Request::options("/s3/layers/a.pmtiles")
            .header(header::ORIGIN, "http://app.mapx.rs")
            .header(header::ACCESS_CONTROL_REQUEST_METHOD, "GET")
            .header(header::ACCESS_CONTROL_REQUEST_HEADERS, "range"),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(headers[header::ACCESS_CONTROL_ALLOW_ORIGIN], "*");
    assert!(
        headers[header::ACCESS_CONTROL_ALLOW_HEADERS]
            .to_str()
            .expect("ascii")
            .contains("range")
    );
    assert!(seen.lock().expect("lock").is_empty());
}

#[tokio::test]
async fn unconfigured_proxy_answers_503() {
    let (status, _, _) = send(
        &router(Config::default()),
        axum::http::Request::get("/s3/layers/a.pmtiles"),
    )
    .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}
