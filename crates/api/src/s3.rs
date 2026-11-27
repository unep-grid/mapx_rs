// SPDX-License-Identifier: GPL-3.0-or-later
//! Read-only proxy to the MapX asset store (D-14).
//!
//! `GET|HEAD /s3/{prefix}/{key…}` streams one object of the MapX HCP store,
//! adding the public-read header the store requires. Only the published
//! prefixes (`style`, `layers`, `masks`, `maps`) are reachable; query strings
//! are dropped, redirects are not followed, and only range and conditional
//! request headers are forwarded. Concurrent transfers are capped and each has
//! a deadline. This store holds the published basemap and map assets; user and
//! app data live elsewhere (D-12).

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::{Path, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use futures_util::StreamExt;
use reqwest::Url;
use tokio::sync::{OwnedSemaphorePermit, Semaphore, mpsc};

/// Header the HCP store needs for anonymous reads of public objects.
const PUBLIC_AUTHORIZATION: &str = "AWS all_users:";

/// Top-level prefixes of the store that may be read.
pub const ALLOWED_PREFIXES: [&str; 4] = ["style", "layers", "masks", "maps"];

/// Client headers passed to the store: byte ranges and revalidation. No
/// content negotiation: objects are served as stored.
const FORWARD_REQUEST: [HeaderName; 6] = [
    header::RANGE,
    header::IF_MATCH,
    header::IF_NONE_MATCH,
    header::IF_MODIFIED_SINCE,
    header::IF_UNMODIFIED_SINCE,
    header::IF_RANGE,
];

/// Store headers passed back. Its caching headers are replaced (it sends
/// `no-store`, which would refetch every tile).
const FORWARD_RESPONSE: [HeaderName; 8] = [
    header::CONTENT_TYPE,
    header::CONTENT_LENGTH,
    header::CONTENT_ENCODING,
    header::CONTENT_RANGE,
    header::ACCEPT_RANGES,
    header::ETAG,
    header::LAST_MODIFIED,
    header::VARY,
];

/// Store statuses passed back as they are; any other becomes 502.
const PASS_STATUS: [StatusCode; 6] = [
    StatusCode::OK,
    StatusCode::PARTIAL_CONTENT,
    StatusCode::NOT_MODIFIED,
    StatusCode::NOT_FOUND,
    StatusCode::PRECONDITION_FAILED,
    StatusCode::RANGE_NOT_SATISFIABLE,
];

/// Objects are versioned by name (`__v2`): an hour is safe for answers with
/// content; a miss is kept a minute; range and precondition failures depend
/// on the request and are never stored.
const CACHE_OK: &str = "public, max-age=3600";
const CACHE_MISS: &str = "public, max-age=60";
const CACHE_NONE: &str = "no-store";

/// Default cap on transfers in flight; above it requests answer 503.
pub const MAX_TRANSFERS: usize = 256;
/// Deadline of one transfer, body included (a full 100 MB object at ~1 MB/s).
pub const TRANSFER_DEADLINE: Duration = Duration::from_secs(300);
/// Chunks buffered between the store and a slow client.
const CHANNEL_CHUNKS: usize = 4;
const EXPOSE_HEADERS: &str = "content-length, content-range, accept-ranges, etag, last-modified";

/// Why a request was refused before reaching the store.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PathError {
    /// Empty, dot or backslash segments, or control characters.
    Invalid,
    /// Outside [`ALLOWED_PREFIXES`], or the bare prefix itself.
    NotAllowed,
}

/// Check a decoded request path (`layers/x.pmtiles`) and return its segments.
///
/// # Errors
/// [`PathError::Invalid`] for malformed paths, [`PathError::NotAllowed`] for
/// paths outside the published prefixes.
pub fn object_segments(path: &str) -> Result<Vec<&str>, PathError> {
    let segments: Vec<&str> = path.split('/').collect();
    let malformed = |s: &&str| {
        s.is_empty()
            || *s == "."
            || *s == ".."
            || s.contains('\\')
            || s.chars().any(char::is_control)
    };
    if segments.iter().any(malformed) {
        return Err(PathError::Invalid);
    }
    match segments.as_slice() {
        [prefix, _, ..] if ALLOWED_PREFIXES.contains(prefix) => Ok(segments),
        _ => Err(PathError::NotAllowed),
    }
}

/// Error building the proxy from its configuration.
#[derive(Debug)]
pub enum ConfigError {
    /// The base URL is not an absolute http(s) URL without credentials,
    /// query or fragment. Carries the rule broken, never the URL.
    BaseUrl(&'static str),
    /// The transfer cap is zero or above what a semaphore holds.
    Limit,
    /// The HTTP client could not be built.
    Client(reqwest::Error),
}

impl std::fmt::Display for ConfigError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::BaseUrl(rule) => write!(f, "invalid S3 proxy base URL: {rule}"),
            Self::Limit => write!(f, "invalid S3 proxy transfer limit"),
            Self::Client(e) => write!(f, "S3 proxy client: {e}"),
        }
    }
}

impl std::error::Error for ConfigError {}

/// The proxy: the store base URL and a shared HTTP client.
#[derive(Debug, Clone)]
pub struct S3Proxy {
    base: Arc<Url>,
    client: reqwest::Client,
    transfers: Arc<Semaphore>,
    deadline: Duration,
}

impl S3Proxy {
    /// Proxy to `base` (e.g. `https://store.example/mapx`).
    ///
    /// # Errors
    /// [`ConfigError`] when the URL is not usable or the client fails to build.
    pub fn new(base: &str) -> Result<Self, ConfigError> {
        Self::with_limits(base, MAX_TRANSFERS, TRANSFER_DEADLINE)
    }

    /// Proxy to `base` with at most `limit` transfers in flight, each ended
    /// after `deadline` whether or not the client keeps reading.
    ///
    /// # Errors
    /// [`ConfigError`] when the URL is not usable or the client fails to build.
    pub fn with_limits(base: &str, limit: usize, deadline: Duration) -> Result<Self, ConfigError> {
        if limit == 0 || limit > Semaphore::MAX_PERMITS {
            return Err(ConfigError::Limit);
        }
        let url = Url::parse(base).map_err(|_| ConfigError::BaseUrl("not a URL"))?;
        if !matches!(url.scheme(), "http" | "https")
            || url.host_str().is_none()
            || url.cannot_be_a_base()
        {
            return Err(ConfigError::BaseUrl("not an absolute http(s) URL"));
        }
        if !url.username().is_empty() || url.password().is_some() {
            return Err(ConfigError::BaseUrl("credentials are not allowed"));
        }
        if url.query().is_some() || url.fragment().is_some() {
            return Err(ConfigError::BaseUrl("query and fragment are not allowed"));
        }
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(30))
            .timeout(deadline)
            .user_agent(concat!("mapx-api/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(ConfigError::Client)?;
        Ok(Self {
            base: Arc::new(url),
            client,
            transfers: Arc::new(Semaphore::new(limit)),
            deadline,
        })
    }

    /// Store URL of an object; each segment is percent-encoded.
    fn object_url(&self, segments: &[&str]) -> Url {
        let mut url = (*self.base).clone();
        if let Ok(mut path) = url.path_segments_mut() {
            path.pop_if_empty().extend(segments);
        }
        url
    }
}

/// Routes under `/s3`. Without a proxy every request answers 503.
pub fn routes(proxy: Option<S3Proxy>) -> Router {
    Router::new()
        .route("/s3/{*path}", get(object).head(object).options(preflight))
        .with_state(proxy)
}

async fn object(
    State(proxy): State<Option<S3Proxy>>,
    method: Method,
    Path(path): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Some(proxy) = proxy else {
        return refusal(StatusCode::SERVICE_UNAVAILABLE);
    };
    let segments = match object_segments(&path) {
        Ok(s) => s,
        Err(PathError::Invalid) => return refusal(StatusCode::BAD_REQUEST),
        Err(PathError::NotAllowed) => return refusal(StatusCode::FORBIDDEN),
    };
    // Held by the transfer task (below) until the object is sent, the client
    // goes away, or the deadline passes.
    let Ok(permit) = proxy.transfers.clone().try_acquire_owned() else {
        return refusal(StatusCode::SERVICE_UNAVAILABLE);
    };
    let mut req = proxy
        .client
        .request(method.clone(), proxy.object_url(&segments))
        .header(header::AUTHORIZATION, PUBLIC_AUTHORIZATION);
    for name in &FORWARD_REQUEST {
        for value in headers.get_all(name) {
            req = req.header(name, value);
        }
    }
    let upstream = match req.send().await {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!(path, error = %e, "s3 proxy: store unreachable");
            return refusal(StatusCode::BAD_GATEWAY);
        }
    };
    let status = upstream.status();
    if !PASS_STATUS.contains(&status) {
        tracing::warn!(path, %status, "s3 proxy: unexpected store status");
        return refusal(StatusCode::BAD_GATEWAY);
    }
    let mut out = HeaderMap::new();
    for name in &FORWARD_RESPONSE {
        for v in upstream.headers().get_all(name) {
            out.append(name, v.clone());
        }
    }
    let cache = match status {
        StatusCode::NOT_FOUND => CACHE_MISS,
        StatusCode::PRECONDITION_FAILED | StatusCode::RANGE_NOT_SATISFIABLE => CACHE_NONE,
        _ => CACHE_OK,
    };
    out.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    out.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    cors(&mut out);
    // A stream body has no size hint, so the store's Content-Length stands,
    // HEAD included (axum sends no body for HEAD).
    let body = Body::from_stream(transfer(upstream, permit, proxy.deadline));
    (status, out, body).into_response()
}

/// Copy the store body into a small channel from a task that owns the
/// transfer permit. The task ends at the deadline even when the client has
/// stopped reading (a stalled stream is never polled, so a deadline inside it
/// would never fire). The task sends `None` once the whole object is copied;
/// a channel that closes without it (deadline, store error) ends the body
/// with an error, so the client never takes a short body for a whole one.
fn transfer(
    upstream: reqwest::Response,
    permit: OwnedSemaphorePermit,
    deadline: Duration,
) -> impl futures_util::Stream<Item = Result<Bytes, std::io::Error>> {
    let (tx, rx) = mpsc::channel::<Option<Result<Bytes, std::io::Error>>>(CHANNEL_CHUNKS);
    tokio::spawn(async move {
        let _permit = permit;
        let copy = async {
            let mut chunks = upstream.bytes_stream();
            while let Some(chunk) = chunks.next().await {
                let chunk = chunk.map_err(std::io::Error::other);
                let failed = chunk.is_err();
                if tx.send(Some(chunk)).await.is_err() || failed {
                    return;
                }
            }
            let _ = tx.send(None).await;
        };
        if tokio::time::timeout(deadline, copy).await.is_err() {
            tracing::warn!("s3 proxy: transfer deadline reached");
        }
    });
    futures_util::stream::unfold(Some(rx), |rx| async move {
        let mut rx = rx?;
        match rx.recv().await {
            Some(Some(chunk)) => Some((chunk, Some(rx))),
            Some(None) => None,
            None => Some((
                Err(std::io::Error::from(std::io::ErrorKind::TimedOut)),
                None,
            )),
        }
    })
}

/// Answer to CORS preflight: the map fetches byte ranges cross-origin.
async fn preflight() -> Response {
    let mut out = HeaderMap::new();
    cors(&mut out);
    out.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, HEAD"),
    );
    out.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static(
            "accept, range, if-match, if-none-match, if-modified-since, if-unmodified-since, if-range",
        ),
    );
    out.insert(
        header::ACCESS_CONTROL_MAX_AGE,
        HeaderValue::from_static("86400"),
    );
    (StatusCode::NO_CONTENT, out).into_response()
}

/// Public read-only data: any origin may read it, without credentials.
fn cors(out: &mut HeaderMap) {
    out.insert(
        header::ACCESS_CONTROL_ALLOW_ORIGIN,
        HeaderValue::from_static("*"),
    );
    out.insert(
        header::ACCESS_CONTROL_EXPOSE_HEADERS,
        HeaderValue::from_static(EXPOSE_HEADERS),
    );
}

fn refusal(status: StatusCode) -> Response {
    let mut out = HeaderMap::new();
    cors(&mut out);
    (status, out).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn published_objects_are_allowed() {
        assert_eq!(
            object_segments("layers/a.pmtiles"),
            Ok(vec!["layers", "a.pmtiles"])
        );
        assert_eq!(
            object_segments("style/v1/glyphs/x.pbf"),
            Ok(vec!["style", "v1", "glyphs", "x.pbf"])
        );
    }

    #[test]
    fn other_prefixes_and_bare_prefixes_are_refused() {
        for p in ["users/a", "layers", "Layers/a", "x/layers/a"] {
            assert_eq!(object_segments(p), Err(PathError::NotAllowed), "{p}");
        }
    }

    #[test]
    fn malformed_paths_are_invalid() {
        for p in [
            "",
            "layers/",
            "layers//a",
            "layers/../users/a",
            "layers/./a",
            "layers/a\\b",
            "layers/a\nb",
            "/layers/a",
        ] {
            assert_eq!(object_segments(p), Err(PathError::Invalid), "{p:?}");
        }
    }

    #[test]
    fn base_url_must_be_plain_http() {
        for b in [
            "ftp://h/x",
            "https://h/x?q=1",
            "https://h/x#f",
            "not a url",
            "mailto:a@b",
            "https://user:s3cret@h/x",
            "https://h/x?X-Amz-Signature=s3cret",
        ] {
            let err = S3Proxy::new(b).expect_err(b).to_string();
            assert!(!err.contains("s3cret"), "{err}");
        }
    }

    #[test]
    fn transfer_limit_must_fit_a_semaphore() {
        let ok = |n| S3Proxy::with_limits("https://h/x", n, TRANSFER_DEADLINE).is_ok();
        assert!(!ok(0));
        assert!(!ok(Semaphore::MAX_PERMITS + 1));
        assert!(ok(1));
    }

    #[test]
    fn object_url_joins_and_encodes_segments() {
        let p = S3Proxy::new("https://h.example/mapx").expect("proxy");
        assert_eq!(
            p.object_url(&["layers", "a b#?.pmtiles"]).as_str(),
            "https://h.example/mapx/layers/a%20b%23%3F.pmtiles"
        );
        let p = S3Proxy::new("https://h.example/mapx/").expect("proxy");
        assert_eq!(
            p.object_url(&["layers", "a"]).as_str(),
            "https://h.example/mapx/layers/a"
        );
        let p = S3Proxy::new("https://h.example").expect("proxy");
        assert_eq!(
            p.object_url(&["layers", "a"]).as_str(),
            "https://h.example/layers/a"
        );
    }
}
