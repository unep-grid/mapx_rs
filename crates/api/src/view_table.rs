// SPDX-License-Identifier: GPL-3.0-or-later
//! Attribute table of a vector view (docs/views.md, "Attribute table"),
//! legacy `getSourceTableAttribute`: `GET /projects/{p}/views/{v}/table`
//! answers one page of the view's columns (`attribute.names`, the styled
//! attribute, `gid`) of its source, in its mask, with the filters of the
//! view, as `mapx_view_table` builds it. A page of the table scans the
//! source, bounded as tile builds are (four at a time, 15 s).
//!
//! Query: `offset` (0), `limit` (100, at most 500), `sort` (a column; else
//! `gid`), `desc=1`; filters: `v` (values, repeated), `lv` / `lr` / `ln`
//! (legend classes: values, `from,to` ranges with an optional `to`, the null
//! class), `min` and `max` (numeric range), `tfrom` and `tto` (time range).

use axum::Json;
use axum::extract::{Path, RawQuery, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use crate::projects::{ProjectsState, internal, personal, unavailable};
use crate::tiles::{BUILDS, TIMEOUT, readable_view};

const DEFAULT_LIMIT: i32 = 100;
const MAX_LIMIT: i32 = 500;

/// The page asked and the filters, from the query string.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct TableQuery {
    pub offset: i32,
    pub limit: i32,
    pub sort: Option<String>,
    pub desc: bool,
    pub values: Vec<String>,
    pub legend_values: Vec<String>,
    pub legend_ranges: Vec<(f64, Option<f64>)>,
    pub legend_nulls: bool,
    pub numeric: Option<(f64, f64)>,
    pub time: Option<(f64, f64)>,
}

fn number(v: &str) -> Result<f64, ()> {
    v.parse::<f64>().ok().filter(|n| n.is_finite()).ok_or(())
}

/// Parses the query; `Err` on a malformed or out-of-range value.
pub(crate) fn parse(raw: Option<&str>) -> Result<TableQuery, ()> {
    let mut q = TableQuery {
        limit: DEFAULT_LIMIT,
        ..TableQuery::default()
    };
    let (mut min, mut max, mut tfrom, mut tto) = (None, None, None, None);
    let url =
        reqwest::Url::parse(&format!("http://q/?{}", raw.unwrap_or_default())).map_err(|_| ())?;
    for (k, v) in url.query_pairs() {
        match k.as_ref() {
            "offset" => q.offset = v.parse().ok().filter(|n| *n >= 0).ok_or(())?,
            "limit" => {
                q.limit = v
                    .parse()
                    .ok()
                    .filter(|n| (1..=MAX_LIMIT).contains(n))
                    .ok_or(())?;
            }
            "sort" => q.sort = Some(v.into_owned()),
            "desc" => q.desc = v == "1",
            "v" => q.values.push(v.into_owned()),
            "lv" => q.legend_values.push(v.into_owned()),
            "lr" => {
                let (from, to) = v.split_once(',').ok_or(())?;
                let to = if to.is_empty() {
                    None
                } else {
                    Some(number(to)?)
                };
                q.legend_ranges.push((number(from)?, to));
            }
            "ln" => q.legend_nulls = v == "1",
            "min" => min = Some(number(&v)?),
            "max" => max = Some(number(&v)?),
            "tfrom" => tfrom = Some(number(&v)?),
            "tto" => tto = Some(number(&v)?),
            _ => {}
        }
    }
    q.numeric = min.zip(max);
    q.time = tfrom.zip(tto);
    Ok(q)
}

/// The view's columns, as legacy: `attribute.names`, the attribute, `gid`; once each.
fn columns(data: &Value) -> Vec<String> {
    let attribute = &data["attribute"];
    let names = attribute["names"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str);
    let mut out: Vec<String> = Vec::new();
    for c in names.chain(attribute["name"].as_str()).chain(["gid"]) {
        if !c.is_empty() && !out.iter().any(|x| x == c) {
            out.push(c.to_owned());
        }
    }
    out
}

pub(crate) async fn table(
    State(state): State<ProjectsState>,
    Path((project, view)): Path<(String, String)>,
    RawQuery(raw): RawQuery,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let Ok(q) = parse(raw.as_deref()) else {
        return personal(
            (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "bad_query" })),
            )
                .into_response(),
        );
    };
    let row = match readable_view(auth, &headers, &project, &view).await {
        Ok(r) => r,
        Err(res) => return res,
    };
    let text = |v: &Value| v.as_str().filter(|s| !s.is_empty()).map(str::to_owned);
    let Some(source) = text(&row.data["source"]["layerInfo"]["name"]).filter(|_| row.kind == "vt")
    else {
        return personal(
            (StatusCode::NOT_FOUND, Json(json!({ "error": "no_table" }))).into_response(),
        );
    };
    let mask = text(&row.data["source"]["layerInfo"]["maskName"]);
    let filter = json!({
        "attribute": row.data["attribute"]["name"],
        "legend": {
            "values": q.legend_values,
            "ranges": q.legend_ranges.iter().map(|(f, t)| json!([f, t])).collect::<Vec<_>>(),
            "nulls": q.legend_nulls,
        },
        "values": q.values,
        "numeric": q.numeric.map(|(a, b)| json!([a, b])),
        "time": q.time.map(|(a, b)| json!([a, b])),
    });
    let Ok(_permit) = BUILDS.acquire().await else {
        return internal(&"table builds closed");
    };
    let found: sqlx::Result<Option<Value>> = async {
        let mut tx = auth.db().begin().await?;
        sqlx::query_scalar!("select set_config('statement_timeout', $1, true)", TIMEOUT)
            .fetch_one(&mut *tx)
            .await?;
        let found = sqlx::query_scalar!(
            "select mapx_view_table($1, $2, $3, $4, $5, $6, $7, $8)",
            source,
            &columns(&row.data),
            mask,
            filter,
            q.sort,
            q.desc,
            q.offset,
            q.limit
        )
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(found)
    }
    .await;
    match found {
        Ok(Some(page)) => personal(Json(page).into_response()),
        Ok(None) => {
            personal((StatusCode::NOT_FOUND, Json(json!({ "error": "no_table" }))).into_response())
        }
        Err(e) => internal(&e),
    }
}

#[cfg(test)]
mod tests {
    use super::{TableQuery, columns, parse};
    use serde_json::json;

    #[test]
    fn a_query_parses_its_page_and_filters() {
        let q = parse(Some("offset=20&limit=50&sort=pop&desc=1&v=a&v=b&lr=1,2&lr=3,&ln=1&min=0&max=9&tfrom=1&tto=2")).expect("query");
        assert_eq!(
            q,
            TableQuery {
                offset: 20,
                limit: 50,
                sort: Some("pop".into()),
                desc: true,
                values: vec!["a".into(), "b".into()],
                legend_values: vec![],
                legend_ranges: vec![(1.0, Some(2.0)), (3.0, None)],
                legend_nulls: true,
                numeric: Some((0.0, 9.0)),
                time: Some((1.0, 2.0)),
            }
        );
        assert_eq!(parse(None).expect("empty").limit, 100);
        for bad in [
            "limit=0",
            "limit=501",
            "offset=-1",
            "lr=1",
            "lr=a,2",
            "min=NaN",
            "min=inf",
        ] {
            assert!(parse(Some(bad)).is_err(), "{bad}");
        }
    }

    #[test]
    fn the_columns_are_the_names_the_attribute_and_gid_once_each() {
        let data = json!({ "attribute": { "name": "pop", "names": ["name", "pop", 3, ""] } });
        assert_eq!(columns(&data), ["name", "pop", "gid"]);
        assert_eq!(columns(&json!({})), ["gid"]);
    }
}
