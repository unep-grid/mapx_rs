// SPDX-License-Identifier: GPL-3.0-or-later
//! Classes for the auto style of the style window (legacy `auto_style`):
//! `GET /projects/{project}/views/{view}/classes?attribute=&method=&bins=`.
//!
//! A numeric attribute: PostGIS gives a sketch of its values (evenly spaced
//! quantiles, `mapx_view_quantiles`); the breaks are computed here (Jenks
//! natural breaks, quantiles, equal intervals or head/tail breaks, as
//! legacy); then PostGIS counts each class exactly
//! (`mapx_view_class_counts`). A text attribute: its values and counts
//! (`mapx_view_summary`). Editors of the view only: `attribute` may name
//! another column of the source (the style window can restyle by it), so
//! readers would learn columns the tiles do not carry.

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::auth::Auth;
use crate::authz::Role;
use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::tiles::{BUILDS, TIMEOUT, readable_view};
use crate::view_source::{SourceKind, SourceQuery};

/// Quantiles in the sketch (its points: one more).
const SKETCH: i32 = 512;
/// Classes asked at most (legacy: 2 to 100).
const MAX_BINS: usize = 100;
/// Text values listed at most (as the summary).
const MAX_VALUES: i32 = 1000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Method {
    Jenks,
    Quantile,
    EqualInterval,
    HeadsTails,
}

impl Method {
    fn parse(s: &str) -> Option<Self> {
        match s {
            "jenks" => Some(Self::Jenks),
            "quantile" => Some(Self::Quantile),
            "equal_interval" => Some(Self::EqualInterval),
            "heads_tails" => Some(Self::HeadsTails),
            _ => None,
        }
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct ClassesQuery {
    attribute: Option<String>,
    method: Option<String>,
    bins: Option<usize>,
}

/// Breaks, ascending and distinct, from the first value to the last: at
/// most `bins + 1`, fewer when the values have fewer distinct places.
pub(crate) fn breaks(sketch: &[f64], method: Method, bins: usize) -> Vec<f64> {
    let (Some(&min), Some(&max)) = (sketch.first(), sketch.last()) else {
        return Vec::new();
    };
    if min >= max || bins < 2 {
        return vec![min, max];
    }
    let raw = match method {
        Method::EqualInterval => (0..=bins)
            .map(|i| min + (max - min) * small(i) / small(bins))
            .collect(),
        Method::Quantile => (0..=bins)
            .map(|i| sketch[(i * (sketch.len() - 1) + bins / 2) / bins])
            .collect(),
        Method::Jenks => jenks(sketch, bins),
        Method::HeadsTails => heads_tails(sketch, bins),
    };
    let mut out: Vec<f64> = Vec::with_capacity(raw.len());
    for b in raw {
        let b = b.clamp(min, max);
        if out.last().is_none_or(|&last| b > last) {
            out.push(b);
        }
    }
    if out.last().is_some_and(|&last| last < max) {
        out.push(max);
    }
    if out.len() < 2 {
        return vec![min, max];
    }
    out
}

/// A count as a float: counts here are small (bins, sketch points).
fn small(n: usize) -> f64 {
    f64::from(u32::try_from(n).unwrap_or(u32::MAX))
}

/// Fisher–Jenks natural breaks (minimal within-class variance) of sorted values.
fn jenks(data: &[f64], k: usize) -> Vec<f64> {
    let n = data.len();
    if k >= n {
        return data.to_vec();
    }
    // lower[l][j]: first index (1-based) of the last class of the best split of
    // the first `l` values in `j` classes; var[l][j]: its variance sum.
    let mut lower = vec![vec![0usize; k + 1]; n + 1];
    let mut var = vec![vec![f64::INFINITY; k + 1]; n + 1];
    for j in 1..=k {
        lower[1][j] = 1;
        var[1][j] = 0.0;
    }
    for l in 2..=n {
        let (mut s1, mut s2, mut w) = (0.0, 0.0, 0.0);
        let mut v = 0.0;
        for m in 1..=l {
            let first = l - m + 1;
            let value = data[first - 1];
            s1 += value;
            s2 += value * value;
            w += 1.0;
            v = s2 - s1 * s1 / w;
            let before = first - 1;
            if before != 0 {
                // j classes need j - 1 values before the last one.
                for j in 2..=k.min(before + 1) {
                    let candidate = v + var[before][j - 1];
                    if var[l][j] >= candidate {
                        lower[l][j] = first;
                        var[l][j] = candidate;
                    }
                }
            }
        }
        lower[l][1] = 1;
        var[l][1] = v;
    }
    let mut out = vec![0.0; k + 1];
    out[0] = data[0];
    out[k] = data[n - 1];
    let mut end = n;
    for j in (2..=k).rev() {
        let first = lower[end][j];
        // The class starts at its lowest value.
        out[j - 1] = data[first - 1];
        end = first - 1;
    }
    out
}

/// Head/tail breaks (heavy-tailed values): the mean splits the values; the
/// head (above it) is split again while it holds under 40 % of them.
fn heads_tails(data: &[f64], k: usize) -> Vec<f64> {
    let mut out = vec![data[0]];
    let mut part: Vec<f64> = data.to_vec();
    while out.len() < k && part.len() > 1 {
        let mean = part.iter().sum::<f64>() / small(part.len());
        let head: Vec<f64> = part.iter().copied().filter(|&v| v > mean).collect();
        if head.is_empty() {
            break;
        }
        out.push(mean);
        if head.len() * 10 >= part.len() * 4 {
            break;
        }
        part = head;
    }
    out.push(data[data.len() - 1]);
    out
}

fn refuse(status: StatusCode, code: &str) -> Response {
    personal((status, Json(json!({ "error": code }))).into_response())
}

/// What the classes are asked of: the source, its mask and null value, the attribute.
struct Ask {
    source: String,
    mask: Option<String>,
    null_value: Option<String>,
    attribute: String,
    method: Method,
    bins: usize,
}

pub(crate) async fn classes(
    State(state): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    Query(q): Query<ClassesQuery>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let row = match readable_view(auth, &headers, &project, &view).await {
        Ok(r) => r,
        Err(res) => return res,
    };
    if !row.editable {
        return refuse(StatusCode::NOT_FOUND, "not_found");
    }
    let text = |v: &Value| v.as_str().filter(|s| !s.is_empty()).map(str::to_owned);
    let Some(source) = text(&row.data["source"]["layerInfo"]["name"]).filter(|_| row.kind == "vt")
    else {
        return refuse(StatusCode::NOT_FOUND, "no_classes");
    };
    let attribute = q
        .attribute
        .filter(|a| !a.is_empty())
        .or_else(|| text(&row.data["attribute"]["name"]));
    let Some(attribute) = attribute.filter(|a| a.len() <= 63) else {
        return refuse(StatusCode::BAD_REQUEST, "bad_attribute");
    };
    // Another column than the view shows: only for who may pick the source
    // (the publishers of `source_info`), as tiles carry the view's columns only.
    let own = row.data["attribute"]["name"].as_str() == Some(attribute.as_str())
        || row.data["attribute"]["names"]
            .as_array()
            .is_some_and(|names| names.iter().any(|n| n.as_str() == Some(attribute.as_str())));
    if !own {
        match may_pick(auth, &headers, &project, &view, &source).await {
            Ok(true) => {}
            Ok(false) => return refuse(StatusCode::NOT_FOUND, "not_found"),
            Err(res) => return res,
        }
    }
    let Some(method) = Method::parse(q.method.as_deref().unwrap_or("jenks")) else {
        return refuse(StatusCode::BAD_REQUEST, "bad_method");
    };
    let bins = q.bins.unwrap_or(5);
    if !(2..=MAX_BINS).contains(&bins) {
        return refuse(StatusCode::BAD_REQUEST, "bad_bins");
    }
    let ask = Ask {
        source,
        mask: text(&row.data["source"]["layerInfo"]["maskName"]),
        null_value: match &row.data["style"]["nulls"][0]["value"] {
            Value::String(s) => Some(s.clone()),
            Value::Number(n) => Some(n.to_string()),
            _ => None,
        },
        attribute,
        method,
        bins,
    };
    let Ok(_permit) = BUILDS.acquire().await else {
        return internal(&"classes builds closed");
    };
    match compute(auth.db(), &ask).await {
        Ok(Some(body)) => personal(Json(body).into_response()),
        Ok(None) => refuse(StatusCode::NOT_FOUND, "no_classes"),
        Err(e) => internal(&e),
    }
}

/// Whether the caller may pick `source` for this view (as `source_info`).
async fn may_pick(
    auth: &Auth,
    headers: &HeaderMap,
    project: &str,
    view: &str,
    source: &str,
) -> Result<bool, Response> {
    let e = crate::view_edit::editing(auth, headers, project, view, true).await?;
    if e.role < Role::Publisher {
        return Ok(false);
    }
    let ids = [source.to_owned()];
    let found = crate::view_source::readable(
        auth.db(),
        project,
        e.user.id,
        e.role,
        SourceQuery {
            text: "",
            ids: Some(&ids),
            limit: 1,
            kind: SourceKind::Vector,
        },
    )
    .await
    .map_err(|err| internal(&err))?;
    Ok(!found.is_empty())
}

/// The answer, in one transaction bounded as tile builds are; None: no such numeric or text column.
async fn compute(db: &sqlx::PgPool, ask: &Ask) -> sqlx::Result<Option<Value>> {
    let mut tx = db.begin().await?;
    sqlx::query_scalar!("select set_config('statement_timeout', $1, true)", TIMEOUT)
        .fetch_one(&mut *tx)
        .await?;
    let sketch = sqlx::query_scalar!(
        "select mapx_view_quantiles($1, $2, $3, $4, $5)",
        ask.source,
        ask.attribute,
        ask.null_value,
        ask.mask,
        SKETCH
    )
    .fetch_one(&mut *tx)
    .await?;
    let out = if let Some(sketch) = sketch {
        let points: Vec<f64> = sketch["sketch"]
            .as_array()
            .map(|a| a.iter().filter_map(Value::as_f64).collect())
            .unwrap_or_default();
        let cuts = breaks(&points, ask.method, ask.bins);
        let counts = if cuts.len() >= 2 {
            sqlx::query_scalar!(
                "select mapx_view_class_counts($1, $2, $3, $4, $5)",
                ask.source,
                ask.attribute,
                ask.null_value,
                ask.mask,
                &cuts
            )
            .fetch_one(&mut *tx)
            .await?
            .unwrap_or_default()
        } else {
            Vec::new()
        };
        let classes: Vec<Value> = cuts
            .windows(2)
            .zip(counts.iter().copied().chain(std::iter::repeat(0)))
            .map(|(w, n)| json!({ "from": w[0], "to": w[1], "count": n }))
            .collect();
        Some(json!({
            "kind": "number",
            "attribute": ask.attribute,
            "count": sketch["count"],
            "min": sketch["min"],
            "max": sketch["max"],
            "classes": classes,
        }))
    } else {
        let summary = sqlx::query_scalar!(
            "select mapx_view_summary($1, $2, $3, $4, $5)",
            ask.source,
            ask.attribute,
            ask.null_value,
            ask.mask,
            MAX_VALUES
        )
        .fetch_one(&mut *tx)
        .await?;
        summary
            .map(|s| s["attribute"].clone())
            .filter(|a| a["kind"] == "text")
            .map(|a| {
                json!({
                    "kind": "text",
                    "attribute": ask.attribute,
                    "values": a["values"],
                    "truncated": a["truncated"],
                })
            })
    };
    tx.commit().await?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn equal_intervals_split_the_range() {
        let s = [0.0, 1.0, 2.0, 10.0];
        assert_eq!(
            breaks(&s, Method::EqualInterval, 5),
            vec![0.0, 2.0, 4.0, 6.0, 8.0, 10.0]
        );
    }

    #[test]
    fn quantiles_follow_the_sketch_and_drop_repeats() {
        let s: Vec<f64> = (0..=100).map(f64::from).collect();
        assert_eq!(
            breaks(&s, Method::Quantile, 4),
            vec![0.0, 25.0, 50.0, 75.0, 100.0]
        );
        let flat = [1.0, 1.0, 1.0, 1.0, 2.0];
        assert_eq!(breaks(&flat, Method::Quantile, 4), vec![1.0, 2.0]);
    }

    #[test]
    fn jenks_finds_the_gaps() {
        let s = [1.0, 2.0, 3.0, 20.0, 21.0, 22.0, 50.0, 51.0];
        assert_eq!(breaks(&s, Method::Jenks, 3), vec![1.0, 20.0, 50.0, 51.0]);
    }

    #[test]
    fn heads_tails_split_the_heavy_tail() {
        let mut s = vec![1.0; 90];
        s.extend([10.0; 8]);
        s.extend([100.0, 1000.0]);
        let b = breaks(&s, Method::HeadsTails, 6);
        assert_eq!(b.first(), Some(&1.0));
        assert_eq!(b.last(), Some(&1000.0));
        assert!(b.len() >= 3, "{b:?}");
        assert!(b.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn one_value_is_one_class() {
        assert_eq!(breaks(&[3.0, 3.0], Method::Jenks, 5), vec![3.0, 3.0]);
        assert!(breaks(&[], Method::Jenks, 5).is_empty());
    }

    #[test]
    fn jenks_on_few_distinct_values_does_not_panic() {
        // A 0/1 column: its 512-point sketch repeats two values.
        let mut s = vec![0.0; 256];
        s.extend(vec![1.0; 256]);
        for k in 2..=10 {
            let b = breaks(&s, Method::Jenks, k);
            assert_eq!(b.first(), Some(&0.0));
            assert_eq!(b.last(), Some(&1.0));
        }
    }
}
