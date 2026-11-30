// SPDX-License-Identifier: GPL-3.0-or-later
//! Roles and authorization (docs/auth.md, "Roles"), as legacy MapX computes
//! them: root administers every project; admin includes publisher, publisher
//! includes member; a non-member of a public project is a guest. Without a
//! role, a project does not exist for the caller (404, never 403), so private
//! projects are not revealed. Inactive projects exist for root only.

use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use serde_json::json;

use crate::auth::store::User;

/// A role in one project, from least to most.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Guest,
    Member,
    Publisher,
    Admin,
}

/// Why a request is refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// No role: the project is not visible (or does not exist).
    NotFound,
    /// Visible, but the role is too low and the caller is anonymous.
    SignInRequired,
    /// Visible, but the role is too low.
    Forbidden,
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        let (status, code) = match self {
            Self::NotFound => (StatusCode::NOT_FOUND, "not_found"),
            Self::SignInRequired => (StatusCode::UNAUTHORIZED, "sign_in_required"),
            Self::Forbidden => (StatusCode::FORBIDDEN, "forbidden"),
        };
        (status, Json(json!({ "error": code }))).into_response()
    }
}

/// The guard of every project route: `role` (None: not visible) must reach
/// `needed`.
///
/// # Errors
/// The [`Refusal`] to answer with.
pub fn require(user: Option<&User>, role: Option<Role>, needed: Role) -> Result<Role, Refusal> {
    match role {
        None => Err(Refusal::NotFound),
        Some(r) if r >= needed => Ok(r),
        Some(_) if user.is_none() => Err(Refusal::SignInRequired),
        Some(_) => Err(Refusal::Forbidden),
    }
}

/// The caller's role in `project`, or None when the project is not visible
/// to them (missing, private without membership, inactive and not root).
///
/// # Errors
/// A database error.
pub async fn project_role(
    db: impl sqlx::PgExecutor<'_>,
    user: Option<&User>,
    project: &str,
) -> sqlx::Result<Option<Role>> {
    let row = sqlx::query!(
        r#"select p.is_public, p.is_active, m.role as "role?: String"
           from projects p
           left join project_members m on m.project_id = p.id and m.user_id = $2
           where p.id = $1"#,
        project,
        user.map(|u| u.id),
    )
    .fetch_optional(db)
    .await?;
    let Some(row) = row else { return Ok(None) };
    let root = user.is_some_and(|u| u.is_root);
    Ok(effective_role(
        root,
        row.is_active,
        row.is_public,
        row.role.as_deref(),
    ))
}

/// The role rules on one project row, without the database.
#[must_use]
pub fn effective_role(
    root: bool,
    is_active: bool,
    is_public: bool,
    membership: Option<&str>,
) -> Option<Role> {
    if root {
        return Some(Role::Admin);
    }
    if !is_active {
        return None;
    }
    match membership {
        Some("admin") => Some(Role::Admin),
        Some("publisher") => Some(Role::Publisher),
        Some("member") => Some(Role::Member),
        _ if is_public => Some(Role::Guest),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn someone(is_root: bool) -> User {
        User {
            id: 1,
            email: "a@x.org".into(),
            language: None,
            is_root,
            is_project_creator: false,
            is_developer: false,
        }
    }

    #[test]
    fn roles_are_ordered() {
        assert!(Role::Guest < Role::Member);
        assert!(Role::Member < Role::Publisher);
        assert!(Role::Publisher < Role::Admin);
    }

    #[test]
    fn effective_role_follows_the_legacy_rules() {
        assert_eq!(
            effective_role(true, false, false, None),
            Some(Role::Admin),
            "root, even inactive"
        );
        assert_eq!(
            effective_role(false, true, false, Some("publisher")),
            Some(Role::Publisher)
        );
        assert_eq!(effective_role(false, true, true, None), Some(Role::Guest));
        assert_eq!(effective_role(false, true, false, None), None);
        assert_eq!(
            effective_role(false, false, true, Some("admin")),
            None,
            "inactive"
        );
        assert_eq!(effective_role(false, true, false, Some("bogus")), None);
    }

    #[test]
    fn require_answers_not_found_sign_in_or_forbidden() {
        let u = someone(false);
        assert_eq!(require(Some(&u), None, Role::Guest), Err(Refusal::NotFound));
        assert_eq!(
            require(None, Some(Role::Guest), Role::Member),
            Err(Refusal::SignInRequired)
        );
        assert_eq!(
            require(Some(&u), Some(Role::Member), Role::Publisher),
            Err(Refusal::Forbidden)
        );
        assert_eq!(
            require(Some(&u), Some(Role::Admin), Role::Publisher),
            Ok(Role::Admin)
        );
    }
}
