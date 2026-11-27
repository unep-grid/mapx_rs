// SPDX-License-Identifier: GPL-3.0-or-later
//! Read-only proxy to the MapX asset store (D-14).
//!
//! `GET|HEAD /s3/{prefix}/{key…}` streams one object of the MapX HCP store,
//! adding the public-read header the store requires. Only the published
//! prefixes (`style`, `layers`, `masks`, `maps`) are reachable; query strings
//! are dropped, redirects are not followed, and only range and conditional
//! request headers are forwarded. This store holds the published basemap and
//! map assets; user and app data live elsewhere (D-12).

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use reqwest::Url;

/// Header the HCP store needs for anonymous reads of public objects.
const PUBLIC_AUTHORIZATION: &str = "AWS all_users:";

/// Top-level prefixes of the store that may be read.
pub const ALLOWED_PREFIXES: [&str; 4] = ["style", "layers", "masks", "maps"];

/// Client headers passed to the store: byte ranges and revalidation.
const FORWARD_REQUEST: [HeaderName; 8] = [
    header::ACCEPT,
    header::ACCEPT_ENCODING,
    header::RANGE,
    header::IF_MATCH,
    header::IF_NONE_MATCH,
    header::IF_MODIFIED_SINCE,
    header::IF_UNMODIFIED_SINCE,
    header::IF_RANGE,
];

/// Store headers passed back. Its caching headers are replaced (it sends
/// `no-store`, which would refetch every tile).
const FORWARD_RESPONSE: [HeaderName; 7] = [
    header::CONTENT_TYPE,
    header::CONTENT_LENGTH,
    header::CONTENT_ENCODING,
    header::CONTENT_RANGE,
    header::ACCEPT_RANGES,
    header::ETAG,
    header::LAST_MODIFIED,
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

const CACHE_CONTROL: &str = "public, max-age=3600";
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
    /// The base URL is not an absolute http(s) URL without query or fragment.
    BaseUrl(String),
    /// The HTTP client could not be built.
    Client(reqwest::Error),
}

impl std::fmt::Display for ConfigError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::BaseUrl(s) => write!(f, "invalid S3 proxy base URL {s:?}"),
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
}

impl S3Proxy {
    /// Proxy to `base` (e.g. `https://store.example/mapx`).
    ///
    /// # Errors
    /// [`ConfigError`] when the URL is not usable or the client fails to build.
    pub fn new(base: &str) -> Result<Self, ConfigError> {
        let url = Url::parse(base).map_err(|_| ConfigError::BaseUrl(base.into()))?;
        let usable = matches!(url.scheme(), "http" | "https")
            && url.host_str().is_some()
            && url.query().is_none()
            && url.fragment().is_none()
            && !url.cannot_be_a_base();
        if !usable {
            return Err(ConfigError::BaseUrl(base.into()));
        }
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(30))
            .user_agent(concat!("mapx-api/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(ConfigError::Client)?;
        Ok(Self {
            base: Arc::new(url),
            client,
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
        if let Some(v) = upstream.headers().get(name) {
            out.insert(name, v.clone());
        }
    }
    out.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(CACHE_CONTROL),
    );
    out.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    cors(&mut out);
    let body = if method == Method::HEAD {
        Body::empty()
    } else {
        Body::from_stream(upstream.bytes_stream())
    };
    (status, out, body).into_response()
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
            "range, if-match, if-none-match, if-modified-since, if-unmodified-since, if-range",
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
        ] {
            assert!(S3Proxy::new(b).is_err(), "{b}");
        }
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
