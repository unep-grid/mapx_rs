// SPDX-License-Identifier: GPL-3.0-or-later
//! Project routes (docs/auth.md, "Roles"). For now the caller's role, which
//! the app reads to show or hide what the role allows.

use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde_json::json;

use crate::auth::Auth;
use crate::authz::{self, Role};

/// Routes under `/projects`; without the auth service every request answers 503.
pub fn routes(auth: Option<Auth>) -> Router {
    Router::new()
        .route("/projects/{id}/role", get(role))
        .with_state(auth)
}

fn internal(e: &dyn std::fmt::Display) -> Response {
    tracing::error!(error = %e, "projects");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({ "error": "internal" })),
    )
        .into_response()
}

/// `{project, role, root}`, or 404 when the project is not visible.
async fn role(
    State(auth): State<Option<Auth>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = auth else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "unavailable" })),
        )
            .into_response();
    };
    let user = match auth.user(&headers).await {
        Ok(u) => u,
        Err(e) => return internal(&e),
    };
    let role = match authz::project_role(auth.db(), user.as_ref(), &id).await {
        Ok(r) => r,
        Err(e) => return internal(&e),
    };
    // Personal answers, refusals included: never cached (a 404 seen before
    // signing in must not hide the project after).
    let res = match authz::require(user.as_ref(), role, Role::Guest) {
        Ok(role) => {
            Json(json!({ "project": id, "role": role, "root": user.is_some_and(|u| u.is_root) }))
                .into_response()
        }
        Err(refusal) => refusal.into_response(),
    };
    ([(header::CACHE_CONTROL, "no-store")], res).into_response()
}
