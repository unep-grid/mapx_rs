// SPDX-License-Identifier: GPL-3.0-or-later
//! Project members (docs/projects.md, "Members"): the admins of a project
//! (root included) list its members, change their roles and contact, and add
//! an existing account by its address. The rules follow the legacy role
//! matrix (`api/modules/project/roles_matrix.js`): one contact at most, who
//! is an admin; an admin never removes their own admin role; a user without
//! a role leaves the project. Every user whose roles changed gets a mail in
//! their language, from the legacy dictionary.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt::Write as _;
use std::sync::LazyLock;

use axum::Json;
use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::PgPool;

use crate::auth::mail::{Mail, language};
use crate::auth::store::User;
use crate::authz::{self, Refusal, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};

/// A member as the role manager shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Member {
    pub id: i64,
    pub email: String,
    pub role: Role,
    pub contact: bool,
}

/// The whole new state of one user in the project.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub user_id: i64,
    /// None: the user leaves the project.
    pub role: Option<ChangeRole>,
    #[serde(default)]
    pub contact: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChangeRole {
    Member,
    Publisher,
    Admin,
}

impl ChangeRole {
    const fn role(self) -> Role {
        match self {
            Self::Member => Role::Member,
            Self::Publisher => Role::Publisher,
            Self::Admin => Role::Admin,
        }
    }

    const fn db(self) -> &'static str {
        match self {
            Self::Member => "member",
            Self::Publisher => "publisher",
            Self::Admin => "admin",
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct Changes {
    pub changes: Vec<Change>,
}

#[derive(Debug, Deserialize)]
pub struct AddBody {
    pub email: String,
}

fn role_of(db: &str) -> Role {
    match db {
        "admin" => Role::Admin,
        "publisher" => Role::Publisher,
        _ => Role::Member,
    }
}

async fn members(db: &mut sqlx::PgConnection, project: &str) -> sqlx::Result<Vec<Member>> {
    let rows = sqlx::query!(
        r#"select u.id, u.email::text as "email!", m.role::text as "role!",
                  exists (select 1 from project_contacts c
                          where c.project_id = m.project_id and c.user_id = u.id) as "contact!"
           from project_members m join users u on u.id = m.user_id
           where m.project_id = $1
           order by u.email"#,
        project
    )
    .fetch_all(&mut *db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| Member {
            id: r.id,
            email: r.email,
            role: role_of(&r.role),
            contact: r.contact,
        })
        .collect())
}

fn error(status: StatusCode, code: &str) -> Response {
    personal((status, Json(json!({ "error": code }))).into_response())
}

fn listed(list: &[Member]) -> Response {
    personal(Json(json!({ "members": list })).into_response())
}

/// The caller, when an admin (or root) of the visible project `id`.
async fn admin(state: &ProjectsState, headers: &HeaderMap, id: &str) -> Result<User, Response> {
    let Some(auth) = state.auth() else {
        return Err(unavailable());
    };
    let user = auth.user(headers).await.map_err(|e| internal(&e))?;
    let role = authz::project_role(auth.db(), user.as_ref(), id)
        .await
        .map_err(|e| internal(&e))?;
    authz::require(user.as_ref(), role, Role::Admin).map_err(|r| personal(r.into_response()))?;
    user.ok_or_else(|| personal(Refusal::SignInRequired.into_response()))
}

/// `GET /projects/{id}/members`: admins only.
pub(crate) async fn list(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if let Err(res) = admin(&state, &headers, &id).await {
        return res;
    }
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let mut conn = match auth.db().acquire().await {
        Ok(c) => c,
        Err(e) => return internal(&e),
    };
    match members(&mut conn, &id).await {
        Ok(list) => listed(&list),
        Err(e) => internal(&e),
    }
}

/// Roles a state grants, lowest first: a role includes the ones below it.
fn granted(role: Option<Role>, contact: bool) -> Vec<&'static str> {
    let mut out = Vec::new();
    for (r, name) in [
        (Role::Member, "member"),
        (Role::Publisher, "publisher"),
        (Role::Admin, "admin"),
    ] {
        if role.is_some_and(|x| x >= r) {
            out.push(name);
        }
    }
    if contact {
        out.push("contact");
    }
    out
}

/// What one user gained and lost.
#[derive(Debug, Default)]
struct Diff {
    added: Vec<&'static str>,
    removed: Vec<&'static str>,
}

enum Outcome {
    Done(Vec<Member>, BTreeMap<i64, Diff>),
    Refused(&'static str),
}

/// The legacy rule a set of changes breaks, if any.
fn refusal(
    before: &HashMap<i64, Member>,
    known: &BTreeSet<i64>,
    caller: &User,
    changes: &[Change],
) -> Option<&'static str> {
    let mut contacts: BTreeSet<i64> = before
        .values()
        .filter(|m| m.contact)
        .map(|m| m.id)
        .collect();
    for c in changes {
        if !known.contains(&c.user_id) {
            return Some("unknown_user");
        }
        if c.contact && c.role != Some(ChangeRole::Admin) {
            return Some("contact_must_be_admin");
        }
        let was_admin = before
            .get(&c.user_id)
            .is_some_and(|m| m.role == Role::Admin);
        if c.user_id == caller.id && was_admin && c.role != Some(ChangeRole::Admin) {
            return Some("own_admin_role");
        }
        if c.contact {
            contacts.insert(c.user_id);
        } else {
            contacts.remove(&c.user_id);
        }
    }
    (contacts.len() > 1).then_some("one_contact")
}

/// Applies `changes` to `project` in one transaction, or refuses them all.
async fn apply(
    db: &PgPool,
    project: &str,
    caller: &User,
    changes: &[Change],
) -> sqlx::Result<Outcome> {
    let mut tx = db.begin().await?;
    // One change of the members of a project at a time.
    sqlx::query!(
        "select pg_advisory_xact_lock(hashtext('mapx.members.' || $1))",
        project
    )
    .execute(&mut *tx)
    .await?;
    let before: HashMap<i64, Member> = members(&mut tx, project)
        .await?
        .into_iter()
        .map(|m| (m.id, m))
        .collect();
    let ids: Vec<i64> = changes.iter().map(|c| c.user_id).collect();
    let known: BTreeSet<i64> = sqlx::query_scalar!("select id from users where id = any($1)", &ids)
        .fetch_all(&mut *tx)
        .await?
        .into_iter()
        .collect();
    if let Some(code) = refusal(&before, &known, caller, changes) {
        return Ok(Outcome::Refused(code));
    }
    let mut diffs = BTreeMap::new();
    for c in changes {
        let old = before.get(&c.user_id);
        let old_roles = granted(old.map(|m| m.role), old.is_some_and(|m| m.contact));
        let new_roles = granted(c.role.map(ChangeRole::role), c.contact);
        let diff = Diff {
            added: new_roles
                .iter()
                .filter(|r| !old_roles.contains(r))
                .copied()
                .collect(),
            removed: old_roles
                .iter()
                .filter(|r| !new_roles.contains(r))
                .copied()
                .collect(),
        };
        if diff.added.is_empty() && diff.removed.is_empty() {
            continue;
        }
        write(&mut tx, project, c).await?;
        diffs.insert(c.user_id, diff);
    }
    let after = members(&mut tx, project).await?;
    tx.commit().await?;
    Ok(Outcome::Done(after, diffs))
}

/// Stores the new state of one user.
async fn write(tx: &mut sqlx::PgConnection, project: &str, c: &Change) -> sqlx::Result<()> {
    match c.role {
        Some(role) => {
            sqlx::query!(
                "insert into project_members (project_id, user_id, role)
                 values ($1, $2, $3::text::project_role)
                 on conflict (project_id, user_id) do update set role = excluded.role",
                project,
                c.user_id,
                role.db()
            )
            .execute(&mut *tx)
            .await?;
        }
        None => {
            sqlx::query!(
                "delete from project_members where project_id = $1 and user_id = $2",
                project,
                c.user_id
            )
            .execute(&mut *tx)
            .await?;
        }
    }
    if c.contact {
        sqlx::query!(
            "insert into project_contacts (project_id, user_id) values ($1, $2)
             on conflict do nothing",
            project,
            c.user_id
        )
        .execute(&mut *tx)
        .await?;
    } else {
        sqlx::query!(
            "delete from project_contacts where project_id = $1 and user_id = $2",
            project,
            c.user_id
        )
        .execute(&mut *tx)
        .await?;
    }
    Ok(())
}

/// `PUT /projects/{id}/members` `{changes: [{userId, role, contact}]}`:
/// admins only; the new list, or 422 with the broken rule.
pub(crate) async fn update(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Result<Json<Changes>, JsonRejection>,
) -> Response {
    let caller = match admin(&state, &headers, &id).await {
        Ok(u) => u,
        Err(res) => return res,
    };
    let Ok(Json(Changes { changes })) = body else {
        return error(StatusCode::BAD_REQUEST, "bad_request");
    };
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let (list, diffs) = match apply(auth.db(), &id, &caller, &changes).await {
        Ok(Outcome::Done(list, diffs)) => (list, diffs),
        Ok(Outcome::Refused(code)) => return error(StatusCode::UNPROCESSABLE_ENTITY, code),
        Err(e) => return internal(&e),
    };
    notify(&state, &id, &diffs).await;
    listed(&list)
}

/// `POST /projects/{id}/members` `{email}`: adds an existing account as a
/// member. 404 `no_account` (invite them), 409 `already_member`.
pub(crate) async fn add(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Result<Json<AddBody>, JsonRejection>,
) -> Response {
    if let Err(res) = admin(&state, &headers, &id).await {
        return res;
    }
    let Ok(Json(AddBody { email })) = body else {
        return error(StatusCode::BAD_REQUEST, "bad_request");
    };
    let email = email.trim();
    if email.len() > 254 || email.parse::<lettre::Address>().is_err() {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "email_invalid");
    }
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let found = sqlx::query!(
        r#"select u.id, exists (select 1 from project_members m
                                where m.project_id = $2 and m.user_id = u.id) as "member!"
           from users u where u.email = $1::text::citext"#,
        email,
        id
    )
    .fetch_optional(auth.db())
    .await;
    let user = match found {
        Ok(Some(u)) => u,
        Ok(None) => return error(StatusCode::NOT_FOUND, "no_account"),
        Err(e) => return internal(&e),
    };
    if user.member {
        return error(StatusCode::CONFLICT, "already_member");
    }
    let done = sqlx::query!(
        "insert into project_members (project_id, user_id, role) values ($1, $2, 'member')
         on conflict do nothing",
        id,
        user.id
    )
    .execute(auth.db())
    .await;
    if let Err(e) = done {
        return internal(&e);
    }
    let mut conn = match auth.db().acquire().await {
        Ok(c) => c,
        Err(e) => return internal(&e),
    };
    match members(&mut conn, &id).await {
        Ok(list) => listed(&list),
        Err(e) => internal(&e),
    }
}

/// Texts of the project mails, by language (legacy dictionary).
static STRINGS: LazyLock<HashMap<String, HashMap<String, String>>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("project_mail_strings.json")).unwrap_or_default()
});

fn text(lang: &str, key: &str) -> String {
    STRINGS
        .get(lang)
        .and_then(|s| s.get(key))
        .or_else(|| STRINGS.get("en").and_then(|s| s.get(key)))
        .cloned()
        .unwrap_or_default()
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

/// The roles mail of one user (legacy `project_roles_updated_mail_*`).
fn roles_mail(to: &str, lang: &str, project_name: &str, project_url: &str, diff: &Diff) -> Mail {
    let names = |roles: &[&str]| {
        roles
            .iter()
            .map(|r| escape(&text(lang, &format!("project_role_{r}"))))
            .collect::<Vec<_>>()
            .join(", ")
    };
    let mut list = String::from("<ul>");
    if !diff.added.is_empty() {
        let _ = write!(
            list,
            "<li>✓ {}: {}</li>",
            escape(&text(lang, "role_added")),
            names(&diff.added)
        );
    }
    if !diff.removed.is_empty() {
        let _ = write!(
            list,
            "<li>✗ {}: {}</li>",
            escape(&text(lang, "role_removed")),
            names(&diff.removed)
        );
    }
    list.push_str("</ul>");
    let html = text(lang, "project_roles_updated_mail_content")
        .replace("{{projectUrl}}", &escape(project_url))
        .replace("{{projectName}}", &escape(project_name))
        .replace("{{roleChangesList}}", &list);
    let subject =
        text(lang, "project_roles_updated_mail_subject").replace("{{nameProject}}", project_name);
    Mail {
        to: to.to_owned(),
        subject,
        text: crate::auth::mail::text_of(&html),
        html,
    }
}

/// Mails every user in `diffs`; a failed mail is logged, never fatal (the
/// change is made).
async fn notify(state: &ProjectsState, project: &str, diffs: &BTreeMap<i64, Diff>) {
    let Some(auth) = state.auth() else { return };
    if diffs.is_empty() {
        return;
    }
    let ids: Vec<i64> = diffs.keys().copied().collect();
    let rows = sqlx::query!(
        r#"select u.id, u.email::text as "email!", u.language, p.title
           from users u, projects p where u.id = any($1) and p.id = $2"#,
        &ids,
        project
    )
    .fetch_all(auth.db())
    .await;
    let rows = match rows {
        Ok(r) => r,
        Err(e) => {
            tracing::error!(error = %e, "members: mail recipients");
            return;
        }
    };
    let url = state.app_url().map_or_else(String::new, |base| {
        format!("{base}/?project={}", urlencoding(project))
    });
    for r in rows {
        let Some(diff) = diffs.get(&r.id) else {
            continue;
        };
        let lang = language(r.language.as_deref());
        let name = r
            .title
            .get(lang)
            .or_else(|| r.title.get("en"))
            .and_then(|v| v.as_str())
            .unwrap_or(project)
            .to_owned();
        let mail = roles_mail(&r.email, lang, &name, &url, diff);
        if let Err(e) = auth.mailer().send(mail).await {
            tracing::warn!(error = %e, "members: roles mail");
        }
    }
}

/// Project ids are `[A-Za-z0-9-]` in practice; anything else is escaped.
fn urlencoding(s: &str) -> String {
    s.bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}
