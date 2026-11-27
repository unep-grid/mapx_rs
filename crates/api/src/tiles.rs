// SPDX-License-Identifier: GPL-3.0-or-later
//! Vector tiles of a view (docs/views.md, "Tiles"):
//! `GET /projects/{project}/views/{view}/tiles/{z}/{x}/{y}` answers the
//! Mapbox vector tile of the view's source, built by PostGIS
//! (`mapx_view_tile`), with the view's attributes only (`attribute.name`
//! and `attribute.names`, as legacy) and `gid` as the feature id. The view
//! must be one the caller reads in that project (the rules of the view
//! list); otherwise 404. The tile layer is named after the view, as legacy.
//! Answers are personal and never cached (`no-store`): a cached tile would
//! outlive a sign-out. A legacy mask source (`layerInfo.maskName`) clips the
//! features. A tile holds at most `MAX_FEATURES` features, takes at most
//! `TIMEOUT`, and at most `CONCURRENT` tiles are built at once, so tiles
//! never take the whole connection pool.

use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde_json::Value;

use crate::authz::{self, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::views::readable;

/// Features in one tile at most.
const MAX_FEATURES: i32 = 50_000;
/// Tiles built at once (the pool has ten connections).
const CONCURRENT: usize = 4;
/// Longest build of one tile.
const TIMEOUT: &str = "15s";
static BUILDS: std::sync::LazyLock<tokio::sync::Semaphore> =
    std::sync::LazyLock::new(|| tokio::sync::Semaphore::new(CONCURRENT));

/// Deepest zoom served (MapLibre overzooms beyond it).
const MAX_ZOOM: u32 = 22;
const MVT: &str = "application/vnd.mapbox-vector-tile";

/// The attributes a view uses, as legacy: `attribute.name` and `attribute.names`.
fn attributes(data: &Value) -> Vec<String> {
    let attribute = &data["attribute"];
    let mut out: Vec<String> = attribute["name"]
        .as_str()
        .map(str::to_owned)
        .into_iter()
        .collect();
    if let Some(names) = attribute["names"].as_array() {
        for n in names.iter().filter_map(Value::as_str) {
            if !out.iter().any(|o| o == n) {
                out.push(n.to_owned());
            }
        }
    }
    out
}

fn not_found() -> Response {
    personal(authz::Refusal::NotFound.into_response())
}

pub(crate) async fn tile(
    State(state): State<ProjectsState>,
    Path((project, view, z, x, y)): Path<(String, String, u32, u32, String)>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    // `y` may carry an extension (`.mvt`, `.pbf`), as tile URLs often do.
    let y = y.split('.').next().unwrap_or_default();
    let Ok(y) = y.parse::<u32>() else {
        return personal(StatusCode::BAD_REQUEST.into_response());
    };
    let side = 1u64 << z.min(MAX_ZOOM);
    if z > MAX_ZOOM || u64::from(x) >= side || u64::from(y) >= side {
        return personal(StatusCode::BAD_REQUEST.into_response());
    }
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    let role = match authz::project_role(auth.db(), user.as_ref(), &project).await {
        Ok(r) => r,
        Err(e) => return internal(&e),
    };
    let role = match authz::require(user.as_ref(), role, Role::Guest) {
        Ok(r) => r,
        Err(refusal) => return personal(refusal.into_response()),
    };
    let rows = match readable(
        auth.db(),
        &project,
        user.as_ref().map(|u| u.id),
        role,
        Some(&view),
    )
    .await
    {
        Ok(r) => r,
        Err(e) => return internal(&e),
    };
    let Some(row) = rows.into_iter().next() else {
        return not_found();
    };
    if row.kind != "vt" {
        return not_found();
    }
    let Some(source) = row.data["source"]["layerInfo"]["name"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
    else {
        return not_found();
    };
    let attributes = attributes(&row.data);
    let mask = row.data["source"]["layerInfo"]["maskName"]
        .as_str()
        .filter(|m| !m.is_empty())
        .map(str::to_owned);
    let (Ok(zi), Ok(xi), Ok(yi)) = (i32::try_from(z), i32::try_from(x), i32::try_from(y)) else {
        return personal(StatusCode::BAD_REQUEST.into_response());
    };
    let Ok(_permit) = BUILDS.acquire().await else {
        return unavailable();
    };
    let built = async {
        let mut tx = auth.db().begin().await?;
        // The timeout ends with the transaction.
        sqlx::query_scalar!("select set_config('statement_timeout', $1, true)", TIMEOUT)
            .fetch_one(&mut *tx)
            .await?;
        let tile = sqlx::query_scalar!(
            "select mapx_view_tile($1, $2, $3, $4, $5, $6, $7, $8)",
            source,
            &attributes,
            zi,
            xi,
            yi,
            view,
            mask,
            MAX_FEATURES,
        )
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok::<_, sqlx::Error>(tile)
    }
    .await;
    match built {
        // Not a vector table (yet): nothing to draw.
        Ok(None) => not_found(),
        Ok(Some(bytes)) if bytes.is_empty() => (
            StatusCode::NO_CONTENT,
            [(header::CACHE_CONTROL, "no-store")],
        )
            .into_response(),
        Ok(Some(bytes)) => (
            [
                (header::CONTENT_TYPE, MVT),
                (header::CACHE_CONTROL, "no-store"),
            ],
            bytes,
        )
            .into_response(),
        Err(e) => internal(&e),
    }
}

#[cfg(test)]
mod tests {
    use super::attributes;
    use serde_json::json;

    #[test]
    fn a_view_uses_its_attribute_and_names() {
        let data = json!({ "attribute": { "name": "pop", "names": ["pop", "mx_t0", 7, "year"] } });
        assert_eq!(attributes(&data), ["pop", "mx_t0", "year"]);
        assert!(attributes(&json!({})).is_empty());
    }
}
