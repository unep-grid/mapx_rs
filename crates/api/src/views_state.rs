// SPDX-License-Identifier: GPL-3.0-or-later
//! The views list state of a project (docs/views.md, "List order"), legacy
//! `states_views` and `tools_project_views_state.R`: the order of the views
//! and their nested groups, as one flat list in order, each entry
//! `{id, type: "item" | "group", group}` (the id of its parent group, or
//! `root`), groups also `{title, color, collapsed}`. Served with the views
//! (`views::list`); saved by admins with `PUT /projects/{id}/views-state`
//! into the `default` state, other legacy states kept.

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::authz::{self, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};

/// Most entries a state may hold (views and groups).
const MAX_ENTRIES: usize = 10_000;
const MAX_ID: usize = 64;
const MAX_TITLE: usize = 200;

/// The `default` state of `states_views` (legacy also kept others), or `[]`.
pub(crate) fn default_state(states: &Value) -> Value {
    states
        .as_array()
        .into_iter()
        .flatten()
        .find(|s| s["id"] == "default")
        .or_else(|| states.as_array().and_then(|a| a.first()))
        .map_or_else(|| json!([]), |s| s["state"].clone())
}

pub(crate) async fn project_state(db: &PgPool, project: &str) -> sqlx::Result<Value> {
    let states = sqlx::query_scalar!("select states_views from projects where id = $1", project)
        .fetch_optional(db)
        .await?;
    Ok(states.map_or_else(|| json!([]), |s| default_state(&s)))
}

fn bad(code: &str) -> Response {
    personal((StatusCode::BAD_REQUEST, Json(json!({ "error": code }))).into_response())
}

fn id_ok(v: &Value) -> Option<&str> {
    v.as_str().filter(|s| {
        !s.is_empty()
            && s.len() <= MAX_ID
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    })
}

/// A state as sent, kept to the known keys; `Err` on a malformed one: unknown
/// type, bad id, a repeated id, a parent group that is not a group before it.
pub(crate) fn validate(state: &Value) -> Result<Value, &'static str> {
    let entries = state.as_array().ok_or("not_a_list")?;
    if entries.len() > MAX_ENTRIES {
        return Err("too_many");
    }
    let mut seen = std::collections::HashSet::new();
    let mut groups = std::collections::HashSet::from(["root".to_owned()]);
    let mut out = Vec::with_capacity(entries.len());
    for e in entries {
        let id = id_ok(&e["id"]).ok_or("bad_id")?;
        if id == "root" || !seen.insert(id.to_owned()) {
            return Err("repeated_id");
        }
        let parent = id_ok(&e["group"]).unwrap_or("root");
        if !groups.contains(parent) {
            return Err("unknown_group");
        }
        match e["type"].as_str() {
            Some("item") => out.push(json!({ "id": id, "type": "item", "group": parent })),
            Some("group") => {
                let title: serde_json::Map<String, Value> = e["title"]
                    .as_object()
                    .into_iter()
                    .flatten()
                    .filter(|(k, v)| {
                        k.len() <= 8 && v.as_str().is_some_and(|t| t.chars().count() <= MAX_TITLE)
                    })
                    .map(|(k, v)| (k.clone(), v.clone()))
                    .collect();
                let color = e["color"].as_str().filter(|c| {
                    let hex = c.strip_prefix('#').unwrap_or("");
                    matches!(hex.len(), 3 | 6) && hex.chars().all(|h| h.is_ascii_hexdigit())
                });
                groups.insert(id.to_owned());
                out.push(json!({
                    "id": id,
                    "type": "group",
                    "group": parent,
                    "title": title,
                    "color": color,
                    "collapsed": e["collapsed"].as_bool().unwrap_or(false),
                }));
            }
            _ => return Err("bad_type"),
        }
    }
    Ok(Value::Array(out))
}

/// The state without items of views that do not exist (any project, any readers).
async fn existing_only(db: &PgPool, state: Value) -> sqlx::Result<Value> {
    let Value::Array(entries) = state else {
        return Ok(state);
    };
    let ids: Vec<String> = entries
        .iter()
        .filter(|e| e["type"] == "item")
        .filter_map(|e| e["id"].as_str().map(str::to_owned))
        .collect();
    let known: std::collections::HashSet<String> = sqlx::query_scalar!(
        r#"select view_id as "view_id!" from views_current where view_id = any($1)"#,
        &ids,
    )
    .fetch_all(db)
    .await?
    .into_iter()
    .collect();
    Ok(Value::Array(
        entries
            .into_iter()
            .filter(|e| {
                e["type"] != "item" || e["id"].as_str().is_some_and(|id| known.contains(id))
            })
            .collect(),
    ))
}

/// `PUT /projects/{id}/views-state` `{state}`: admins save the list state of
/// their project (the `default` state; others kept as they are).
pub(crate) async fn save(
    State(st): State<ProjectsState>,
    Path(project): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let Some(auth) = st.auth() else {
        return unavailable();
    };
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    let role = match authz::project_role(auth.db(), user.as_ref(), &project).await {
        Ok(r) => r,
        Err(e) => return internal(&e),
    };
    if let Err(refusal) = authz::require(user.as_ref(), role, Role::Admin) {
        return personal(refusal.into_response());
    }
    let state = match validate(&body["state"]) {
        Ok(s) => s,
        Err(code) => return bad(code),
    };
    // Items of views that no longer exist are dropped; the others are kept,
    // readable by this admin or not (a member's private view keeps its place).
    let state = match existing_only(auth.db(), state).await {
        Ok(s) => s,
        Err(e) => return internal(&e),
    };
    let saved = sqlx::query!(
        r#"update projects
           set states_views = coalesce((select jsonb_agg(s) from jsonb_array_elements(states_views) s
                                        where s ->> 'id' <> 'default'), '[]'::jsonb)
                              || jsonb_build_array(jsonb_build_object('id', 'default',
                                     'label', jsonb_build_object('en', 'Default'), 'state', $2::jsonb)),
               modified_at = now()
           where id = $1"#,
        project,
        state,
    )
    .execute(auth.db())
    .await;
    match saved {
        Ok(_) => personal(Json(json!({ "state": state })).into_response()),
        Err(e) => internal(&e),
    }
}

#[cfg(test)]
mod tests {
    use super::{default_state, validate};
    use serde_json::json;

    #[test]
    fn the_default_state_is_read_from_the_legacy_list() {
        let states = json!([{ "id": "other", "state": [1] }, { "id": "default", "state": [{ "id": "V", "type": "item", "group": "root" }] }]);
        assert_eq!(
            default_state(&states),
            json!([{ "id": "V", "type": "item", "group": "root" }])
        );
        assert_eq!(default_state(&json!([])), json!([]));
    }

    #[test]
    fn a_state_keeps_known_keys_and_refuses_broken_trees() {
        let ok = json!([
            { "id": "g1", "type": "group", "group": "root", "title": { "en": "Water", "x": 3 }, "color": "#3366ff", "extra": 1 },
            { "id": "MX-V1", "type": "item", "group": "g1" },
            { "id": "MX-V2", "type": "item" },
        ]);
        assert_eq!(
            validate(&ok),
            Ok(json!([
                { "id": "g1", "type": "group", "group": "root", "title": { "en": "Water" }, "color": "#3366ff", "collapsed": false },
                { "id": "MX-V1", "type": "item", "group": "g1" },
                { "id": "MX-V2", "type": "item", "group": "root" },
            ]))
        );
        assert_eq!(
            validate(&json!([{ "id": "V", "type": "item", "group": "nope" }])),
            Err("unknown_group")
        );
        assert_eq!(
            validate(&json!([{ "id": "V", "type": "item" }, { "id": "V", "type": "item" }])),
            Err("repeated_id")
        );
        assert_eq!(
            validate(&json!([{ "id": "a b", "type": "item" }])),
            Err("bad_id")
        );
        assert_eq!(
            validate(&json!([{ "id": "V", "type": "x" }])),
            Err("bad_type")
        );
        assert_eq!(validate(&json!({})), Err("not_a_list"));
        // A bad colour is dropped, not an error.
        assert_eq!(
            validate(&json!([{ "id": "g", "type": "group", "color": "red" }])).expect("state")[0]["color"],
            json!(null)
        );
    }
}
