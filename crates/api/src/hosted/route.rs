// SPDX-License-Identifier: GPL-3.0-or-later
//! `GET|HEAD /projects/{project}/views/{view}/file` (docs/hosted.md,
//! "Reading"): one byte range of the hosted file of a view. The view must be
//! one the caller reads in that project (the rule of tiles), of a type that
//! draws a hosted file (`vp`, `vr`); its source (`data.source.id`) a hosted source.
//! The range is bounded ([`super::range::MAX_RANGE`]); the answer is
//! personal, revalidated by its `ETag` (the file's SHA-256, immutable).

use axum::Router;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use serde_json::Value;

use super::Objects;
use super::range::{self, RangeError};
use crate::auth::Auth;
use crate::projects::{internal, personal, unavailable};

/// View types whose source is a hosted file.
const HOSTED_VIEWS: [&str; 2] = ["vp", "vr"];

#[derive(Clone)]
struct FileState {
    auth: Option<Auth>,
    objects: Option<Objects>,
}

/// The route; without the auth service or a store it answers 503.
pub fn routes(auth: Option<Auth>, objects: Option<Objects>) -> Router {
    Router::new()
        .route("/projects/{id}/views/{view}/file", get(file))
        .with_state(FileState { auth, objects })
}

/// The stored file of a source: key, size, SHA-256.
struct Stored {
    key: String,
    size: u64,
    sha256: String,
}

fn stored(data: &Value) -> Option<Stored> {
    let f = &data["file"];
    Some(Stored {
        key: f["key"]
            .as_str()
            .filter(|k| k.starts_with("sources/"))?
            .to_owned(),
        size: f["size"].as_u64()?,
        sha256: f["sha256"].as_str()?.to_owned(),
    })
}

fn not_found() -> Response {
    personal(StatusCode::NOT_FOUND.into_response())
}

fn refuse(status: StatusCode, code: &str, size: u64) -> Response {
    personal(
        (
            status,
            [(header::CONTENT_RANGE, format!("bytes */{size}"))],
            axum::Json(serde_json::json!({ "error": code })),
        )
            .into_response(),
    )
}

/// The stored file of a view of a hosted type, or the refusal (404: another
/// type, no source, not a hosted one).
async fn source_file(auth: &Auth, row: &crate::views::ViewRow) -> Result<Stored, Response> {
    if !HOSTED_VIEWS.contains(&row.kind.as_str()) {
        return Err(not_found());
    }
    let Some(source) = row.data["source"]["id"].as_str().filter(|s| !s.is_empty()) else {
        return Err(not_found());
    };
    let data = sqlx::query_scalar!(
        r#"select data as "data!" from sources_current
           where source_id = $1 and type in ('pmtiles', 'cog')"#,
        source
    )
    .fetch_optional(auth.db())
    .await
    .map_err(|e| internal(&e))?;
    data.as_ref().and_then(stored).ok_or_else(not_found)
}

async fn file(
    State(state): State<FileState>,
    Path((project, view)): Path<(String, String)>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    let (Some(auth), Some(objects)) = (state.auth.as_ref(), state.objects.as_ref()) else {
        return unavailable();
    };
    let row = match crate::tiles::readable_view(auth, &headers, &project, &view).await {
        Ok(r) => r,
        Err(res) => return res,
    };
    let file = match source_file(auth, &row).await {
        Ok(f) => f,
        Err(res) => return res,
    };
    let etag = format!("\"{}\"", file.sha256);
    let common = |res: &mut Response| {
        let h = res.headers_mut();
        h.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
        h.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-cache"),
        );
        h.insert(header::VARY, HeaderValue::from_static("cookie"));
        if let Ok(v) = HeaderValue::from_str(&etag) {
            h.insert(header::ETAG, v);
        }
    };
    if headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(',').any(|t| t.trim() == etag || t.trim() == "*"))
    {
        let mut res = StatusCode::NOT_MODIFIED.into_response();
        common(&mut res);
        return res;
    }
    if method == Method::HEAD {
        let mut res = (
            [(header::CONTENT_LENGTH, file.size.to_string())],
            axum::body::Body::empty(),
        )
            .into_response();
        common(&mut res);
        return res;
    }
    let wanted = headers.get(header::RANGE).and_then(|v| v.to_str().ok());
    let (first, last) = match range::parse(wanted, file.size) {
        Ok(r) => r,
        Err(RangeError::Required) => {
            return refuse(StatusCode::BAD_REQUEST, "range_required", file.size);
        }
        Err(RangeError::Unsatisfiable) => {
            return refuse(
                StatusCode::RANGE_NOT_SATISFIABLE,
                "range_not_satisfiable",
                file.size,
            );
        }
        Err(RangeError::TooLarge) => {
            return refuse(
                StatusCode::RANGE_NOT_SATISFIABLE,
                "range_too_large",
                file.size,
            );
        }
    };
    let bytes = match objects.read(&file.key, first, last).await {
        Ok(Some(b)) if u64::try_from(b.len()).ok() == Some(last - first + 1) => b,
        Ok(Some(_)) => {
            tracing::error!(view, "hosted file: short read");
            return internal(&"short read");
        }
        Ok(None) => {
            tracing::error!(view, "hosted file: object missing");
            return not_found();
        }
        Err(e) => return internal(&e),
    };
    let mut res = (
        StatusCode::PARTIAL_CONTENT,
        [
            (header::CONTENT_TYPE, "application/octet-stream".to_owned()),
            (
                header::CONTENT_RANGE,
                format!("bytes {first}-{last}/{}", file.size),
            ),
        ],
        bytes,
    )
        .into_response();
    common(&mut res);
    res
}
