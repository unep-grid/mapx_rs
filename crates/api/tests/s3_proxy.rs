// SPDX-License-Identifier: GPL-3.0-or-later
//! `/s3` proxy against local stand-ins for the MapX store.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use http_body_util::BodyExt;
use mapx_api::{Config, router, s3::S3Proxy};
use tower::ServiceExt;

const OBJECT: &str = "0123456789";
const ETAG: &str = "\"e1\"";

/// What a store saw (method, path and query, headers), and where its
/// `moved` object redirects to.
#[derive(Clone, Default)]
struct Store {
    seen: Arc<Mutex<Vec<(Method, String, HeaderMap)>>>,
    redirect_to: String,
}

impl Store {
    fn requests(&self) -> Vec<(Method, String, HeaderMap)> {
        self.seen.lock().expect("lock").clone()
    }
}

fn has(req: &Request, name: header::HeaderName, value: &str) -> bool {
    req.headers().get(name).is_some_and(|v| v == value)
}

async fn store(State(store): State<Store>, req: Request) -> Response {
    let target = req
        .uri()
        .path_and_query()
        .map(ToString::to_string)
        .unwrap_or_default();
    store
        .seen
        .lock()
        .expect("lock")
        .push((req.method().clone(), target, req.headers().clone()));
    if !has(&req, header::AUTHORIZATION, "AWS all_users:") {
        return (
            StatusCode::FOUND,
            [(header::LOCATION, "https://elsewhere.example/")],
        )
            .into_response();
    }
    let range = req
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());
    let if_range_stale = req
        .headers()
        .get(header::IF_RANGE)
        .is_some_and(|v| v != ETAG);
    match (req.uri().path(), range) {
        ("/mapx/layers/a.pmtiles", _) if has(&req, header::IF_NONE_MATCH, ETAG) => {
            (StatusCode::NOT_MODIFIED, [(header::ETAG, ETAG)]).into_response()
        }
        ("/mapx/layers/a.pmtiles", Some("bytes=0-3")) if !if_range_stale => (
            StatusCode::PARTIAL_CONTENT,
            [
                (header::CONTENT_TYPE, "application/x-protomaps"),
                (header::CONTENT_RANGE, "bytes 0-3/10"),
                (header::ACCEPT_RANGES, "bytes"),
                (header::ETAG, ETAG),
                (header::CACHE_CONTROL, "no-cache,no-store"),
                (header::SET_COOKIE, "s=1"),
            ],
            &OBJECT[..4],
        )
            .into_response(),
        ("/mapx/layers/a.pmtiles", Some("bytes=20-")) => (
            StatusCode::RANGE_NOT_SATISFIABLE,
            [(header::CONTENT_RANGE, "bytes */10")],
        )
            .into_response(),
        ("/mapx/layers/a.pmtiles", _) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "application/x-protomaps"),
                (header::ETAG, ETAG),
            ],
            OBJECT,
        )
            .into_response(),
        ("/mapx/layers/moved", _) => (
            StatusCode::FOUND,
            [(header::LOCATION, store.redirect_to.as_str())],
        )
            .into_response(),
        // Larger than the channel: a client that stops reading stalls the copy.
        ("/mapx/layers/big", _) => Body::from_stream(futures_util::stream::iter(
            (0..512).map(|_| Ok::<_, std::io::Error>(vec![0u8; 16 * 1024])),
        ))
        .into_response(),
        // Never ends: holds its transfer until the deadline.
        ("/mapx/layers/endless", _) => {
            Body::from_stream(futures_util::stream::pending::<Result<&str, std::io::Error>>())
                .into_response()
        }
        ("/mapx/layers/vary", _) => {
            let mut res = OBJECT.into_response();
            res.headers_mut()
                .append(header::VARY, "origin".parse().expect("value"));
            res.headers_mut()
                .append(header::VARY, "accept".parse().expect("value"));
            res
        }
        // Length unknown to the store: no Content-Length, on HEAD too.
        ("/mapx/layers/streamed", _) => {
            Body::from_stream(futures_util::stream::iter([Ok::<_, std::io::Error>(
                OBJECT,
            )]))
            .into_response()
        }
        ("/mapx/layers/denied", _) => StatusCode::FORBIDDEN.into_response(),
        _ => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn serve(app: Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let addr = listener.local_addr().expect("addr");
    tokio::spawn(async move { axum::serve(listener, app).await.expect("serve") });
    format!("http://{addr}")
}

/// A store, and a second one its `moved` object redirects to.
async fn stores() -> (String, Store, Store) {
    let other = Store::default();
    let other_url = serve(Router::new().fallback(store).with_state(other.clone())).await;
    let main = Store {
        redirect_to: format!("{other_url}/mapx/layers/a.pmtiles"),
        ..Store::default()
    };
    let url = serve(Router::new().fallback(store).with_state(main.clone())).await;
    (format!("{url}/mapx"), main, other)
}

async fn api_with_limit(limit: usize, deadline: Duration) -> (Router, Store, Store) {
    let (base, main, other) = stores().await;
    let proxy = S3Proxy::with_limits(&base, limit, deadline).expect("proxy");
    (
        router(Config {
            s3: Some(proxy),
            auth: None,
            default_project: None,
            app_url: None,
            search: None,
            upload: None,
            objects: None,
        }),
        main,
        other,
    )
}

async fn api() -> (Router, Store, Store) {
    api_with_limit(16, Duration::from_secs(30)).await
}

fn get(path: &str) -> axum::http::request::Builder {
    axum::http::Request::get(path)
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
    let (app, main, _) = api().await;
    let (status, headers, body) = send(
        &app,
        get("/s3/layers/a.pmtiles?x-id=1")
            .header(header::RANGE, "bytes=0-3")
            .header(header::ACCEPT_ENCODING, "gzip")
            .header(header::COOKIE, "session=secret")
            .header(header::AUTHORIZATION, "Bearer user-token"),
    )
    .await;
    assert_eq!(status, StatusCode::PARTIAL_CONTENT);
    assert_eq!(body, b"0123");
    assert_eq!(headers[header::CONTENT_RANGE], "bytes 0-3/10");
    assert_eq!(headers[header::ETAG], ETAG);
    assert_eq!(headers[header::CACHE_CONTROL], "public, max-age=3600");
    assert_eq!(headers[header::ACCESS_CONTROL_ALLOW_ORIGIN], "*");
    assert!(
        headers[header::ACCESS_CONTROL_EXPOSE_HEADERS]
            .to_str()
            .expect("ascii")
            .contains("content-range")
    );
    assert!(!headers.contains_key(header::SET_COOKIE));

    let seen = main.requests();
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
    assert!(
        !sent.contains_key(header::ACCEPT_ENCODING),
        "no content negotiation"
    );
}

#[tokio::test]
async fn conditional_and_unsatisfiable_requests_pass_through() {
    let (app, _, _) = api().await;
    let (status, headers, body) = send(
        &app,
        get("/s3/layers/a.pmtiles").header(header::IF_NONE_MATCH, ETAG),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_MODIFIED);
    assert_eq!(headers[header::ETAG], ETAG);
    assert_eq!(headers[header::CACHE_CONTROL], "public, max-age=3600");
    assert!(body.is_empty());

    let stale = get("/s3/layers/a.pmtiles")
        .header(header::RANGE, "bytes=0-3")
        .header(header::IF_RANGE, "\"old\"");
    let (status, _, body) = send(&app, stale).await;
    assert_eq!(
        (status, body.as_slice()),
        (StatusCode::OK, OBJECT.as_bytes()),
        "stale If-Range gets the whole object"
    );

    let (status, headers, _) = send(
        &app,
        get("/s3/layers/a.pmtiles").header(header::RANGE, "bytes=20-"),
    )
    .await;
    assert_eq!(status, StatusCode::RANGE_NOT_SATISFIABLE);
    assert_eq!(headers[header::CONTENT_RANGE], "bytes */10");
    assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    assert_eq!(headers[header::ACCESS_CONTROL_ALLOW_ORIGIN], "*");
}

#[tokio::test]
async fn head_over_http_keeps_the_object_length_and_sends_no_body() {
    let (app, main, _) = api().await;
    let url = serve(app).await;
    let res = reqwest::Client::new()
        .head(format!("{url}/s3/layers/a.pmtiles"))
        .send()
        .await
        .expect("head");
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers()[header::CONTENT_LENGTH], "10");
    assert!(res.bytes().await.expect("body").is_empty());
    assert_eq!(main.requests()[0].0, Method::HEAD);

    let res = reqwest::Client::new()
        .head(format!("{url}/s3/layers/streamed"))
        .send()
        .await
        .expect("head");
    assert_eq!(res.status(), StatusCode::OK);
    assert!(
        !res.headers().contains_key(header::CONTENT_LENGTH),
        "no invented length"
    );
}

#[tokio::test]
async fn misses_errors_and_redirects_do_not_leak() {
    let (app, main, other) = api().await;
    let (status, headers, _) = send(&app, get("/s3/layers/missing")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(headers[header::CACHE_CONTROL], "public, max-age=60");

    let (status, headers, _) = send(&app, get("/s3/layers/moved")).await;
    assert_eq!(status, StatusCode::BAD_GATEWAY);
    assert!(!headers.contains_key(header::LOCATION));
    assert!(other.requests().is_empty(), "redirect not followed");

    assert_eq!(
        send(&app, get("/s3/layers/denied")).await.0,
        StatusCode::BAD_GATEWAY
    );
    assert_eq!(main.requests().len(), 3);
}

#[tokio::test]
async fn paths_outside_the_published_prefixes_never_reach_the_store() {
    let (app, main, _) = api().await;
    for (path, expected) in [
        ("/s3/users/a", StatusCode::FORBIDDEN),
        ("/s3/layers", StatusCode::FORBIDDEN),
        ("/s3/layers/%2e%2e/users/a", StatusCode::BAD_REQUEST),
        ("/s3/layers//a", StatusCode::BAD_REQUEST),
    ] {
        assert_eq!(send(&app, get(path)).await.0, expected, "{path}");
    }
    assert!(main.requests().is_empty());
}

#[tokio::test]
async fn transfers_above_the_cap_are_refused_until_the_deadline_frees_one() {
    let (app, _, _) = api_with_limit(1, Duration::from_millis(300)).await;
    let req = |p: &str| get(p).body(Body::empty()).expect("request");
    let stalled = app
        .clone()
        .oneshot(req("/s3/layers/big"))
        .await
        .expect("first");
    assert_eq!(stalled.status(), StatusCode::OK);
    // Let the transfer task start, so a slot freed by it would show.
    tokio::time::sleep(Duration::from_millis(50)).await;
    let refused = app
        .clone()
        .oneshot(req("/s3/layers/a.pmtiles"))
        .await
        .expect("second");
    assert_eq!(
        refused.status(),
        StatusCode::SERVICE_UNAVAILABLE,
        "the only slot is taken"
    );
    tokio::time::sleep(Duration::from_millis(500)).await;
    // The first body is still alive and unread: the deadline freed its slot.
    let after = app
        .clone()
        .oneshot(req("/s3/layers/a.pmtiles"))
        .await
        .expect("third");
    assert_eq!(after.status(), StatusCode::OK);
    stalled
        .into_body()
        .collect()
        .await
        .expect_err("a stalled transfer ends with an error, not a short body");
}

#[tokio::test]
async fn every_vary_line_passes_back() {
    let (app, _, _) = api().await;
    let (_, headers, _) = send(&app, get("/s3/layers/vary")).await;
    let vary: Vec<_> = headers
        .get_all(header::VARY)
        .iter()
        .map(|v| v.to_str().expect("ascii"))
        .collect();
    assert_eq!(vary, ["origin", "accept"]);
}

#[tokio::test]
async fn preflight_allows_range_reads_from_any_origin() {
    let (app, main, _) = api().await;
    let (status, headers, _) = send(
        &app,
        axum::http::Request::options("/s3/layers/a.pmtiles")
            .header(header::ORIGIN, "http://app.mapx.rs")
            .header(header::ACCESS_CONTROL_REQUEST_METHOD, "GET")
            .header(header::ACCESS_CONTROL_REQUEST_HEADERS, "range, accept"),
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
    assert!(
        headers[header::ACCESS_CONTROL_ALLOW_HEADERS]
            .to_str()
            .expect("ascii")
            .contains("accept")
    );
    assert!(main.requests().is_empty());
}

#[tokio::test]
async fn unconfigured_proxy_answers_503() {
    let (status, _, _) = send(&router(Config::default()), get("/s3/layers/a.pmtiles")).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}
