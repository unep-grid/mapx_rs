// SPDX-License-Identifier: GPL-3.0-or-later
//! Project members (docs/projects.md, "Members"): the admins of a project
//! (root included) list its members, change their roles and contact, and add
//! an existing account by its address. The rules follow the legacy role
//! matrix (`api/modules/project/roles_matrix.js`): one contact at most, who
//! is an admin; an admin never removes their own admin role; a user without
//! a role leaves the project. Here also: the project keeps an admin, and a
//! change made from a stale view is refused (409). Every user whose roles
//! changed gets a mail in their language; the other admins get a summary.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use axum::Json;
use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::auth::mail::language;
use crate::auth::store::User;
use crate::authz::{self, Refusal, Role};
use crate::project_mail::{Diff, project_name, project_url, roles_mail, summary_mail};
use crate::projects::{ProjectsState, internal, personal, unavailable};

/// A member as the role manager shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Member {
    pub id: i64,
    pub email: String,
    pub role: Role,
    pub contact: bool,
}

/// One user's state: a role (None: out of the project) and the contact flag.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Grant {
    role: Option<Role>,
    contact: bool,
}

/// A change as sent: every field required (`role: null` removes).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RawChange {
    user_id: i64,
    role: Value,
    contact: bool,
    /// The state the edit started from (`{role, contact}`).
    expected: RawGrant,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RawGrant {
    role: Value,
    contact: bool,
}

#[derive(Debug, Deserialize)]
pub struct Changes {
    changes: Vec<RawChange>,
}

#[derive(Debug, Deserialize)]
pub struct AddBody {
    pub email: String,
}

/// A checked change.
#[derive(Debug)]
struct Change {
    user_id: i64,
    next: Grant,
    expected: Grant,
}

/// A role or null (out of the project); `Err` for anything else.
fn parse_role(v: &Value) -> Result<Option<Role>, ()> {
    match v.as_str() {
        None if v.is_null() => Ok(None),
        Some("member") => Ok(Some(Role::Member)),
        Some("publisher") => Ok(Some(Role::Publisher)),
        Some("admin") => Ok(Some(Role::Admin)),
        _ => Err(()),
    }
}

/// The changes, or None for a malformed body (unknown role, a user twice).
fn parse(raw: Vec<RawChange>) -> Option<Vec<Change>> {
    let mut seen = BTreeSet::new();
    raw.into_iter()
        .map(|c| {
            seen.insert(c.user_id).then_some(())?;
            Some(Change {
                user_id: c.user_id,
                next: Grant {
                    role: parse_role(&c.role).ok()?,
                    contact: c.contact,
                },
                expected: Grant {
                    role: parse_role(&c.expected.role).ok()?,
                    contact: c.expected.contact,
                },
            })
        })
        .collect()
}

const fn db_role(role: Role) -> &'static str {
    match role {
        Role::Admin => "admin",
        Role::Publisher => "publisher",
        Role::Member | Role::Guest => "member",
    }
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
async fn admin(
    db: impl sqlx::PgExecutor<'_>,
    user: Option<User>,
    id: &str,
) -> Result<User, Response> {
    let role = authz::project_role(db, user.as_ref(), id)
        .await
        .map_err(|e| internal(&e))?;
    authz::require(user.as_ref(), role, Role::Admin).map_err(|r| personal(r.into_response()))?;
    user.ok_or_else(|| personal(Refusal::SignInRequired.into_response()))
}

/// The signed-in caller, when an admin (or root) of `id`.
async fn caller(state: &ProjectsState, headers: &HeaderMap, id: &str) -> Result<User, Response> {
    let Some(auth) = state.auth() else {
        return Err(unavailable());
    };
    let user = auth.user(headers).await.map_err(|e| internal(&e))?;
    admin(auth.db(), user, id).await
}

/// One change of the members of a project at a time.
async fn lock(tx: &mut sqlx::PgConnection, project: &str) -> sqlx::Result<()> {
    sqlx::query!(
        "select pg_advisory_xact_lock(hashtext('mapx.members.' || $1))",
        project
    )
    .execute(&mut *tx)
    .await?;
    Ok(())
}

/// `GET /projects/{id}/members`: admins only.
pub(crate) async fn list(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if let Err(res) = caller(&state, &headers, &id).await {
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
fn granted(g: Option<Grant>) -> Vec<&'static str> {
    let mut out = Vec::new();
    let role = g.and_then(|g| g.role);
    for r in [Role::Member, Role::Publisher, Role::Admin] {
        if role.is_some_and(|x| x >= r) {
            out.push(db_role(r));
        }
    }
    if g.is_some_and(|g| g.contact) {
        out.push("contact");
    }
    out
}

fn diff(before: Option<Grant>, after: Option<Grant>) -> Diff {
    let (old, new) = (granted(before), granted(after));
    Diff {
        added: new.iter().filter(|r| !old.contains(r)).copied().collect(),
        removed: old.iter().filter(|r| !new.contains(r)).copied().collect(),
    }
}

enum Outcome {
    Done(Vec<Member>, BTreeMap<i64, Diff>),
    Refused(StatusCode, &'static str),
}

/// The rule a set of changes breaks, if any (`before`: the members now,
/// `contacts`: every contact of the project).
fn refusal(
    before: &HashMap<i64, Member>,
    contacts: &BTreeSet<i64>,
    caller: &User,
    changes: &[Change],
) -> Option<(StatusCode, &'static str)> {
    let unprocessable = |code| Some((StatusCode::UNPROCESSABLE_ENTITY, code));
    let mut contacts = contacts.clone();
    let mut admins: BTreeSet<i64> = before
        .values()
        .filter(|m| m.role == Role::Admin)
        .map(|m| m.id)
        .collect();
    let had_admin = !admins.is_empty();
    for c in changes {
        // Only members are changed here; accounts join by address (POST).
        let Some(now) = before.get(&c.user_id) else {
            return unprocessable("unknown_user");
        };
        let current = Grant {
            role: Some(now.role),
            contact: now.contact,
        };
        if current != c.expected {
            return Some((StatusCode::CONFLICT, "conflict"));
        }
        if c.next.contact && c.next.role != Some(Role::Admin) {
            return unprocessable("contact_must_be_admin");
        }
        if c.user_id == caller.id && now.role == Role::Admin && c.next.role != Some(Role::Admin) {
            return unprocessable("own_admin_role");
        }
        if c.next.contact {
            contacts.insert(c.user_id);
        } else {
            contacts.remove(&c.user_id);
        }
        if c.next.role == Some(Role::Admin) {
            admins.insert(c.user_id);
        } else {
            admins.remove(&c.user_id);
        }
    }
    if contacts.len() > 1 {
        return unprocessable("one_contact");
    }
    if had_admin && admins.is_empty() {
        return unprocessable("last_admin");
    }
    None
}

/// Checks the caller again and applies `changes` to `project` in one
/// transaction, under the project lock, or refuses them all.
async fn apply(
    db: &PgPool,
    project: &str,
    user: User,
    changes: &[Change],
) -> Result<Outcome, Response> {
    let fail = |e: sqlx::Error| internal(&e);
    let mut tx = db.begin().await.map_err(fail)?;
    lock(&mut tx, project).await.map_err(fail)?;
    // Under the lock: a concurrent change may have taken the caller's role.
    let caller = admin(&mut *tx, Some(user), project).await?;
    let before: HashMap<i64, Member> = members(&mut tx, project)
        .await
        .map_err(fail)?
        .into_iter()
        .map(|m| (m.id, m))
        .collect();
    let contacts: BTreeSet<i64> = sqlx::query_scalar!(
        "select user_id from project_contacts where project_id = $1",
        project
    )
    .fetch_all(&mut *tx)
    .await
    .map_err(fail)?
    .into_iter()
    .collect();
    if let Some((status, code)) = refusal(&before, &contacts, &caller, changes) {
        // Ended now: the member lock never outlives the answer.
        tx.rollback().await.map_err(fail)?;
        return Ok(Outcome::Refused(status, code));
    }
    let mut diffs = BTreeMap::new();
    for c in changes {
        let old = before.get(&c.user_id).map(|m| Grant {
            role: Some(m.role),
            contact: m.contact,
        });
        let d = diff(old, Some(c.next));
        if d.added.is_empty() && d.removed.is_empty() {
            continue;
        }
        write(&mut tx, project, c).await.map_err(fail)?;
        diffs.insert(c.user_id, d);
    }
    let after = members(&mut tx, project).await.map_err(fail)?;
    tx.commit().await.map_err(fail)?;
    Ok(Outcome::Done(after, diffs))
}

/// Stores the new state of one user.
async fn write(tx: &mut sqlx::PgConnection, project: &str, c: &Change) -> sqlx::Result<()> {
    if let Some(role) = c.next.role {
        sqlx::query!(
            "insert into project_members (project_id, user_id, role)
             values ($1, $2, $3::text::project_role)
             on conflict (project_id, user_id) do update set role = excluded.role",
            project,
            c.user_id,
            db_role(role)
        )
        .execute(&mut *tx)
        .await?;
    } else {
        sqlx::query!(
            "delete from project_members where project_id = $1 and user_id = $2",
            project,
            c.user_id
        )
        .execute(&mut *tx)
        .await?;
        // Out of the project: an open invitation of the address no longer lets them back.
        sqlx::query!(
            "update project_invitations i set expires_at = now() from users u
             where i.project_id = $1 and u.id = $2 and i.email = u.email
               and i.accepted_at is null and i.expires_at > now()",
            project,
            c.user_id
        )
        .execute(&mut *tx)
        .await?;
    }
    if c.next.contact {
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

/// `PUT /projects/{id}/members` `{changes: [{userId, role, contact,
/// expected: {role, contact}}]}`: admins only; the new list, 422 with the
/// broken rule, or 409 `conflict` when a member changed since `expected`.
pub(crate) async fn update(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Result<Json<Changes>, JsonRejection>,
) -> Response {
    // Refusals of a non-admin come before any word on the body.
    let user = match caller(&state, &headers, &id).await {
        Ok(u) => u,
        Err(res) => return res,
    };
    let Some(changes) = body.ok().and_then(|Json(b)| parse(b.changes)) else {
        return error(StatusCode::BAD_REQUEST, "bad_request");
    };
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let (list, diffs) = match apply(auth.db(), &id, user, &changes).await {
        Ok(Outcome::Done(list, diffs)) => (list, diffs),
        Ok(Outcome::Refused(status, code)) => return error(status, code),
        Err(res) => return res,
    };
    notify(&state, &id, &diffs, &list).await;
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
    let user = match caller(&state, &headers, &id).await {
        Ok(u) => u,
        Err(res) => return res,
    };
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
    match add_member(auth.db(), &id, user, email).await {
        Ok(Ok(list)) => listed(&list),
        Ok(Err((status, code))) => error(status, code),
        Err(res) => res,
    }
}

type AddOutcome = Result<Vec<Member>, (StatusCode, &'static str)>;

async fn add_member(
    db: &PgPool,
    project: &str,
    user: User,
    email: &str,
) -> Result<AddOutcome, Response> {
    let fail = |e: sqlx::Error| internal(&e);
    let mut tx = db.begin().await.map_err(fail)?;
    lock(&mut tx, project).await.map_err(fail)?;
    admin(&mut *tx, Some(user), project).await?;
    let Some(account) =
        sqlx::query_scalar!("select id from users where email = $1::text::citext", email)
            .fetch_optional(&mut *tx)
            .await
            .map_err(fail)?
    else {
        tx.rollback().await.map_err(fail)?;
        return Ok(Err((StatusCode::NOT_FOUND, "no_account")));
    };
    let added = sqlx::query!(
        "insert into project_members (project_id, user_id, role) values ($1, $2, 'member')
         on conflict do nothing",
        project,
        account
    )
    .execute(&mut *tx)
    .await
    .map_err(fail)?;
    if added.rows_affected() == 0 {
        tx.rollback().await.map_err(fail)?;
        return Ok(Err((StatusCode::CONFLICT, "already_member")));
    }
    let list = members(&mut tx, project).await.map_err(fail)?;
    tx.commit().await.map_err(fail)?;
    Ok(Ok(list))
}

/// Mails every user in `diffs`, and a summary to the admins after the
/// change who are not among them. A failed mail is logged, never fatal: the
/// change is made.
async fn notify(
    state: &ProjectsState,
    project: &str,
    diffs: &BTreeMap<i64, Diff>,
    after: &[Member],
) {
    let Some(auth) = state.auth() else { return };
    if diffs.is_empty() {
        return;
    }
    let admins = after
        .iter()
        .filter(|m| m.role == Role::Admin && !diffs.contains_key(&m.id))
        .map(|m| m.id);
    let ids: Vec<i64> = diffs.keys().copied().chain(admins).collect();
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
    let url = project_url(state.app_url(), project);
    let emails: HashMap<i64, &str> = rows.iter().map(|r| (r.id, r.email.as_str())).collect();
    let changes: Vec<(String, Diff)> = diffs
        .iter()
        .filter_map(|(id, d)| Some(((*emails.get(id)?).to_owned(), d.clone())))
        .collect();
    for r in &rows {
        let lang = language(r.language.as_deref());
        let name = project_name(&r.title, lang, project);
        let mail = match diffs.get(&r.id) {
            Some(d) => roles_mail(&r.email, lang, &name, &url, d),
            None => summary_mail(&r.email, lang, &name, &url, &changes),
        };
        if let Err(e) = auth.mailer().send(mail).await {
            tracing::warn!(error = %e, "members: roles mail");
        }
    }
}
