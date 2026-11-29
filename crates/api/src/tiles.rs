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

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use crate::authz::{self, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::views::readable;

/// Features in one tile at most.
const MAX_FEATURES: i32 = 50_000;
/// Tiles built at once (the pool has ten connections).
const CONCURRENT: usize = 4;
/// Longest build of one tile.
pub(crate) const TIMEOUT: &str = "15s";
pub(crate) static BUILDS: std::sync::LazyLock<tokio::sync::Semaphore> =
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

/// The view `view` as the caller reads it in `project` (the rules of the view list), or the refusal.
pub(crate) async fn readable_view(
    auth: &crate::auth::Auth,
    headers: &HeaderMap,
    project: &str,
    view: &str,
) -> Result<crate::views::ViewRow, Response> {
    let user = auth.user(headers).await.map_err(|e| internal(&e))?;
    let role = authz::project_role(auth.db(), user.as_ref(), project)
        .await
        .map_err(|e| internal(&e))?;
    let role = authz::require(user.as_ref(), role, Role::Guest)
        .map_err(|refusal| personal(refusal.into_response()))?;
    readable(
        auth.db(),
        project,
        user.as_ref().map(|u| u.id),
        role,
        Some(view),
        false,
    )
    .await
    .map_err(|e| internal(&e))?
    .into_iter()
    .next()
    .ok_or_else(not_found)
}

/// A legacy extent `{lng1, lat1, lng2, lat2}` in range, or None.
fn stored_extent(data: &Value) -> Option<[f64; 4]> {
    let e = &data["geometry"]["extent"];
    let [w, s, east, n] = ["lng1", "lat1", "lng2", "lat2"].map(|k| e[k].as_f64());
    let (w, s, east, n) = (w?, s?, east?, n?);
    let ok = (-180.0..=180.0).contains(&w)
        && (-180.0..=180.0).contains(&east)
        && (-90.0..=90.0).contains(&s)
        && (-90.0..=90.0).contains(&n)
        && w <= east
        && s <= n;
    ok.then_some([w, s, east, n])
}

/// The metadata bounding box of a source (`meta.spatial.bbox`), or None.
async fn metadata_extent(db: &sqlx::PgPool, source: &str) -> sqlx::Result<Option<[f64; 4]>> {
    let bbox = sqlx::query_scalar!(
        "select data #> '{meta,spatial,bbox}' from sources_current where source_id = $1",
        source
    )
    .fetch_optional(db)
    .await?
    .flatten();
    let Some(meta) = bbox else { return Ok(None) };
    let get = |k: &str| meta[k].as_f64();
    let (Some(west), Some(south), Some(east), Some(north)) = (
        get("lng_min"),
        get("lat_min"),
        get("lng_max"),
        get("lat_max"),
    ) else {
        return Ok(None);
    };
    let ok = (-180.0..=180.0).contains(&west)
        && (-180.0..=180.0).contains(&east)
        && (-90.0..=90.0).contains(&south)
        && (-90.0..=90.0).contains(&north)
        && west <= east
        && south <= north;
    Ok(ok.then_some([west, south, east, north]))
}

/// The extent of the features of a source (in a mask), read from its table:
/// a whole-table scan, so bounded as tile builds are (time, concurrency).
async fn table_extent(
    db: &sqlx::PgPool,
    source: &str,
    mask: Option<&str>,
) -> sqlx::Result<Option<[f64; 4]>> {
    let Ok(_permit) = BUILDS.acquire().await else {
        return Ok(None);
    };
    let mut tx = db.begin().await?;
    sqlx::query_scalar!("select set_config('statement_timeout', $1, true)", TIMEOUT)
        .fetch_one(&mut *tx)
        .await?;
    let found = sqlx::query_scalar!("select mapx_source_extent($1, $2)", source, mask)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(found
        .filter(|v| v.len() == 4)
        .map(|v| [v[0], v[1], v[2], v[3]]))
}

/// `GET /projects/{project}/views/{view}/extent`: `{extent: [west, south, east,
/// north]}`: the stored extent of the view, else the metadata box of its
/// source (vector: its table; raster: `metadataId`), else (vector views) the
/// extent of its features, inside its mask; 404 `no_extent` without one.
pub(crate) async fn extent(
    State(state): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let row = match readable_view(auth, &headers, &project, &view).await {
        Ok(r) => r,
        Err(res) => return res,
    };
    let answer = |e: [f64; 4]| personal(Json(json!({ "extent": e })).into_response());
    if let Some(e) = stored_extent(&row.data) {
        return answer(e);
    }
    let text = |v: &Value| v.as_str().filter(|s| !s.is_empty()).map(str::to_owned);
    let layer = text(&row.data["source"]["layerInfo"]["name"]);
    let mask = text(&row.data["source"]["layerInfo"]["maskName"]);
    let metadata = if row.kind == "vt" {
        layer.clone()
    } else {
        text(&row.data["source"]["metadataId"])
    };
    // A masked view: the metadata box of its source would reveal what the mask hides.
    if let (Some(source), None) = (&metadata, &mask) {
        match metadata_extent(auth.db(), source).await {
            Ok(Some(e)) => return answer(e),
            Ok(None) => {}
            Err(e) => return internal(&e),
        }
    }
    if let (true, Some(source)) = (row.kind == "vt", layer) {
        match table_extent(auth.db(), &source, mask.as_deref()).await {
            Ok(Some(e)) => return answer(e),
            Ok(None) => {}
            Err(e) => return internal(&e),
        }
    }
    personal((StatusCode::NOT_FOUND, Json(json!({ "error": "no_extent" }))).into_response())
}

/// Most values listed in a text summary (legacy `maxRowsCount` was a million).
const MAX_VALUES: i32 = 1000;

/// `{attribute, time}`: the summary of the source of a vector view for its
/// filters (`mapx_view_summary`, docs/views.md "Filters"), in its mask; a
/// whole-table scan, bounded as tile builds are. 404 `no_summary` for a view
/// without a vector source.
pub(crate) async fn summary(
    State(state): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let row = match readable_view(auth, &headers, &project, &view).await {
        Ok(r) => r,
        Err(res) => return res,
    };
    let text = |v: &Value| v.as_str().filter(|s| !s.is_empty()).map(str::to_owned);
    let source = text(&row.data["source"]["layerInfo"]["name"]).filter(|_| row.kind == "vt");
    let Some(source) = source else {
        return personal(
            (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "no_summary" })),
            )
                .into_response(),
        );
    };
    let mask = text(&row.data["source"]["layerInfo"]["maskName"]);
    let attribute = text(&row.data["attribute"]["name"]).unwrap_or_default();
    // The null value of the view (its null rule): left out of ranges and values.
    let null_value = match &row.data["style"]["nulls"][0]["value"] {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    };
    let Ok(_permit) = BUILDS.acquire().await else {
        return internal(&"summary builds closed");
    };
    let found: sqlx::Result<Option<Value>> = async {
        let mut tx = auth.db().begin().await?;
        sqlx::query_scalar!("select set_config('statement_timeout', $1, true)", TIMEOUT)
            .fetch_one(&mut *tx)
            .await?;
        let found = sqlx::query_scalar!(
            "select mapx_view_summary($1, $2, $3, $4, $5)",
            source,
            attribute,
            null_value,
            mask,
            MAX_VALUES
        )
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(found)
    }
    .await;
    match found {
        Ok(Some(summary)) => personal(Json(summary).into_response()),
        Ok(None) => personal(
            (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "no_summary" })),
            )
                .into_response(),
        ),
        Err(e) => internal(&e),
    }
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
    let row = match readable_view(auth, &headers, &project, &view).await {
        Ok(r) => r,
        Err(res) => return res,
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
