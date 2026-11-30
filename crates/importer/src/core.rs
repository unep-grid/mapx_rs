// SPDX-License-Identifier: GPL-3.0-or-later
//! Core entities: truncate and reload in one transaction. Sessions and
//! pending login codes go too, and project invitations: they point at user
//! and project ids the import replaces.
//!
//! Legacy rows are read from the typed foreign tables of the `legacy`
//! schema, normalised in Rust (`crate::normalise`) and written in batches
//! (`UNNEST` arrays). Nothing is kept in memory after a table is written,
//! except the accepted exclusions: legacy keys deliberately left out or
//! changed (dangling reference, merged account, quarantined version...),
//! which the reconciliation (`crate::reconcile`) uses to explain
//! differences between the legacy database and the target.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde_json::Value;
use sqlx::{PgPool, Postgres, Transaction};
use time::{OffsetDateTime, PrimitiveDateTime};

use crate::normalise::{self, Access};
use crate::report::Report;
use crate::{Error, Step};

type Tx = Transaction<'static, Postgres>;
type Ts = Option<OffsetDateTime>;

/// Rows per batch insert.
const BATCH: usize = 500;

/// Accepted exclusions: (check, key) -> reason.
pub(crate) type Exclusions = BTreeMap<(&'static str, String), &'static str>;

const DANGLING_USER: &str = "dangling user reference";
const DANGLING_PROJECT: &str = "dangling project reference";
const DANGLING_VIEW: &str = "dangling view reference";
const MERGED: &str = "merged email collision";
const REMAPPED: &str = "user remapped after email merge";
const MISSING_EMAIL: &str = "missing email";
const UNSUPPORTED_TYPE: &str = "unsupported type (quarantined)";
const INVALID_PROJECT: &str = "project without boundary type";
const I18N_DROPPED: &str = "non-string i18n value dropped";
const INVALID_THEME: &str = "theme without colors object";

/// A source or a view: stable id and current type.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct ItemRow {
    pub(crate) id: String,
    pub(crate) kind: String,
}

/// What the load leaves for the layer copy and the reconciliation.
#[derive(Debug, Default)]
pub(crate) struct Loaded {
    /// Sources with a supported current version.
    pub(crate) sources: Vec<ItemRow>,
    /// Every legacy source id, whatever its versions.
    pub(crate) legacy_source_ids: HashSet<String>,
    /// Accepted exclusions.
    pub(crate) exclusions: Exclusions,
}

/// How a legacy user reference resolves in the target.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum UserRef {
    /// Same id.
    Kept(i64),
    /// Merged account: points at the kept account.
    Remapped(i64),
    /// No such user.
    Dangling,
}

/// Users present in the target and the merge map of email collisions.
#[derive(Debug, Default)]
pub(crate) struct Users {
    ids: HashSet<i64>,
    remap: HashMap<i64, i64>,
}

impl Users {
    pub(crate) fn resolve(&self, id: i64) -> UserRef {
        if let Some(kept) = self.remap.get(&id) {
            UserRef::Remapped(*kept)
        } else if self.ids.contains(&id) {
            UserRef::Kept(id)
        } else {
            UserRef::Dangling
        }
    }
}

struct Ctx<'a> {
    report: &'a mut Report,
    loaded: Loaded,
    users: Users,
    projects: HashSet<String>,
}

impl Ctx<'_> {
    fn exclude(&mut self, chk: &'static str, key: String, reason: &'static str) {
        self.loaded.exclusions.insert((chk, key), reason);
    }

    /// Resolve a single-valued user reference of the row keyed `key` in
    /// check `chk` (the whole payload differs when it changes).
    fn user_column(&mut self, id: Option<i32>, chk: &'static str, key: &str) -> Option<i64> {
        match self.users.resolve(i64::from(id?)) {
            UserRef::Kept(id) => Some(id),
            UserRef::Remapped(id) => {
                self.report.issue("users.references_remapped", 1);
                self.exclude(chk, key.to_owned(), REMAPPED);
                Some(id)
            }
            UserRef::Dangling => {
                self.report.issue("users.references_dangling", 1);
                self.exclude(chk, key.to_owned(), DANGLING_USER);
                None
            }
        }
    }

    /// Resolve a user that is part of a key `<prefix>|<id>` in check `chk`.
    fn user_key(&mut self, id: i64, chk: &'static str, prefix: &str) -> Option<i64> {
        match self.users.resolve(id) {
            UserRef::Kept(id) => Some(id),
            UserRef::Remapped(kept) => {
                self.report.issue("users.references_remapped", 1);
                self.exclude(chk, format!("{prefix}|{id}"), REMAPPED);
                self.exclude(chk, format!("{prefix}|{kept}"), REMAPPED);
                Some(kept)
            }
            UserRef::Dangling => {
                self.report.issue("users.references_dangling", 1);
                self.exclude(chk, format!("{prefix}|{id}"), DANGLING_USER);
                None
            }
        }
    }

    fn project(&mut self, id: Option<String>, chk: &'static str, key: &str) -> Option<String> {
        let id = id?;
        if self.projects.contains(&id) {
            Some(id)
        } else {
            self.report.issue("projects.references_dangling", 1);
            self.exclude(chk, key.to_owned(), DANGLING_PROJECT);
            None
        }
    }
}

fn utc(ts: Option<PrimitiveDateTime>) -> Ts {
    ts.map(PrimitiveDateTime::assume_utc)
}

fn blank(s: &str) -> bool {
    s.trim_matches(' ').is_empty()
}

/// Email collisions under the target's citext semantics, before any write.
///
/// # Errors
/// Refuses when collisions exist and merging is not allowed.
async fn preflight_emails(
    target: &PgPool,
    merge: bool,
    users: &mut Users,
    report: &mut Report,
) -> Result<(), Error> {
    let r = sqlx::query!(
        r#"select count(*) as "groups!", coalesce(sum(n - 1), 0)::bigint as "extra!"
           from (select count(*) as n from legacy.mx_users
                 where id is not null and nullif(btrim(email), '') is not null
                 group by email::citext having count(*) > 1) d"#
    )
    .fetch_one(target)
    .await
    .step("preflight email collisions")?;
    report.issue(
        "users.email_collision_groups",
        usize::try_from(r.groups).unwrap_or(0),
    );
    if r.extra == 0 {
        return Ok(());
    }
    if !merge {
        return Err(Error::Refused(format!(
            "{} email collision groups ({} accounts) under case-insensitive emails; \
             rerun with --merge-email-collisions to keep the lowest id of each group",
            r.groups, r.extra
        )));
    }
    let rows = sqlx::query!(
        r#"select id as "id!", keep as "keep!" from (
             select id, min(id) over (partition by email::citext) as keep
             from legacy.mx_users
             where id is not null and nullif(btrim(email), '') is not null) x
           where id <> keep"#
    )
    .fetch_all(target)
    .await
    .step("plan email merges")?;
    for r in rows {
        users.remap.insert(i64::from(r.id), i64::from(r.keep));
    }
    Ok(())
}

/// Truncate the core tables and reload them from the legacy database.
pub(crate) async fn load(
    target: &PgPool,
    merge_emails: bool,
    report: &mut Report,
) -> Result<Loaded, Error> {
    let mut users = Users::default();
    preflight_emails(target, merge_emails, &mut users, report).await?;

    let mut tx = target.begin().await.step("begin core transaction")?;
    sqlx::query!(
        "truncate users, projects, project_members, project_contacts, themes, \
         sources, source_versions, source_version_editors, source_version_readers, \
         views, view_versions, view_version_editors, view_version_readers, \
         project_external_views, translations, countries, gemet_terms, config, \
         importer.quarantine, sessions, auth_codes, email_changes, project_invitations, uploads, \
         source_edit_locks \
         restart identity"
    )
    .execute(&mut *tx)
    .await
    .step("truncate core tables")?;

    let mut ctx = Ctx {
        report,
        loaded: Loaded::default(),
        users,
        projects: HashSet::new(),
    };
    load_users(&mut tx, &mut ctx).await?;
    let views_external = load_projects(&mut tx, &mut ctx).await?;
    load_themes(&mut tx, &mut ctx).await?;
    load_sources(&mut tx, &mut ctx).await?;
    let views = load_views(&mut tx, &mut ctx).await?;
    load_external_views(&mut tx, &mut ctx, views_external, &views).await?;
    reference_tables(&mut tx).await?;
    skipped_tables(&mut tx, ctx.report).await?;

    // Identity sequences continue after the imported ids.
    sqlx::query!(
        "select setval(pg_get_serial_sequence('users', 'id'), \
           coalesce((select max(id) from users), 0) + 1, false) as users, \
         setval(pg_get_serial_sequence('source_versions', 'id'), \
           coalesce((select max(id) from source_versions), 0) + 1, false) as sources, \
         setval(pg_get_serial_sequence('view_versions', 'id'), \
           coalesce((select max(id) from view_versions), 0) + 1, false) as views"
    )
    .fetch_one(&mut *tx)
    .await
    .step("reset identity sequences")?;

    tx.commit().await.step("commit core transaction")?;
    Ok(ctx.loaded)
}

async fn load_users(tx: &mut Tx, ctx: &mut Ctx<'_>) -> Result<(), Error> {
    let rows = sqlx::query!(
        "select id, email, validated, hidden, date_validated, date_hidden, \
         date_last_visit, data from legacy.mx_users order by id"
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy users")?;
    let mut id = Vec::new();
    let mut email = Vec::new();
    let mut validated = Vec::new();
    let mut validated_at = Vec::new();
    let mut hidden = Vec::new();
    let mut hidden_at = Vec::new();
    let mut last_visit = Vec::new();
    let mut language = Vec::new();
    let mut preferences = Vec::new();
    for r in rows {
        let Some(uid) = r.id.map(i64::from) else {
            ctx.report.issue("users.missing_id", 1);
            continue;
        };
        let Some(mail) = r.email.filter(|e| !blank(e)) else {
            ctx.exclude("users", uid.to_string(), MISSING_EMAIL);
            continue;
        };
        if ctx.users.remap.contains_key(&uid) {
            ctx.report.issue("users.merged", 1);
            ctx.exclude("users", uid.to_string(), MERGED);
            continue;
        }
        let user = r.data.as_ref().and_then(|d| d.get("user"));
        let prefs = user
            .and_then(|u| u.get("preferences"))
            .filter(|p| p.is_object())
            .cloned()
            .unwrap_or_else(|| Value::Object(serde_json::Map::new()));
        language.push(
            prefs
                .get("language")
                .or_else(|| user.and_then(|u| u.pointer("/cache/last_language")))
                .and_then(Value::as_str)
                .map(str::to_owned),
        );
        ctx.users.ids.insert(uid);
        id.push(uid);
        email.push(mail);
        validated.push(r.validated.unwrap_or(false));
        validated_at.push(utc(r.date_validated));
        hidden.push(r.hidden.unwrap_or(false));
        hidden_at.push(utc(r.date_hidden));
        last_visit.push(utc(r.date_last_visit));
        preferences.push(prefs);
    }
    for start in (0..id.len()).step_by(BATCH) {
        let end = (start + BATCH).min(id.len());
        sqlx::query!(
            "insert into users (id, email, is_validated, validated_at, is_hidden, \
             hidden_at, last_visit_at, language, preferences) \
             select * from unnest($1::bigint[], $2::text[], $3::bool[], \
               $4::timestamptz[], $5::bool[], $6::timestamptz[], $7::timestamptz[], \
               $8::text[], $9::jsonb[])",
            &id[start..end],
            &email[start..end],
            &validated[start..end],
            &validated_at[start..end] as &[Ts],
            &hidden[start..end],
            &hidden_at[start..end] as &[Ts],
            &last_visit[start..end] as &[Ts],
            &language[start..end] as &[Option<String>],
            &preferences[start..end],
        )
        .execute(&mut **tx)
        .await
        .step("insert users")?;
    }
    Ok(())
}

/// Collected project columns for one batch insert.
#[derive(Default)]
struct ProjectCols {
    id: Vec<String>,
    short_id: Vec<Option<String>>,
    alias: Vec<Option<String>>,
    title: Vec<Value>,
    description: Vec<Value>,
    active: Vec<bool>,
    public: Vec<bool>,
    allow_join: Vec<bool>,
    creator: Vec<Option<i64>>,
    created: Vec<Ts>,
    modified: Vec<Ts>,
    map_position: Vec<Option<Value>>,
    map_projection: Vec<Option<Value>>,
    boundary: Vec<String>,
    countries: Vec<Value>,
    topics: Vec<Value>,
    states_views: Vec<Value>,
    theme_ref: Vec<Option<String>>,
    logo: Vec<Option<String>>,
    org_name: Vec<Option<String>>,
    org_contact_name: Vec<Option<String>>,
    org_contact_email: Vec<Option<String>>,
    terms: Vec<Option<String>>,
    rank: Vec<Option<i32>>,
    legacy: Vec<bool>,
}

/// Accept every key of a project that cannot be imported.
fn exclude_project(ctx: &mut Ctx<'_>, id: &str, m: &normalise::Members, views: Option<&Value>) {
    for chk in ["projects", "projects.creator"] {
        ctx.exclude(chk, id.to_owned(), INVALID_PROJECT);
    }
    for (uid, _) in &m.members {
        ctx.exclude("project_members", format!("{id}|{uid}"), INVALID_PROJECT);
    }
    for uid in &m.contacts {
        ctx.exclude("project_contacts", format!("{id}|{uid}"), INVALID_PROJECT);
    }
    for v in normalise::string_list(views).0 {
        ctx.exclude(
            "project_external_views",
            format!("{id}|{v}"),
            INVALID_PROJECT,
        );
    }
}

/// Load projects, memberships and contacts; return the external view lists.
async fn load_projects(
    tx: &mut Tx,
    ctx: &mut Ctx<'_>,
) -> Result<Vec<(String, Option<Value>)>, Error> {
    let rows = sqlx::query!(
        "select pid, id, id_old, title, description, active, public, admins, members, \
         publishers, map_position, countries, creator, date_created, date_modified, \
         alias, allow_join, contacts, states_views, map_projection, theme, logo, \
         org_name, org_contact_name, org_contact_email, terms_of_use, \
         map_boundary_type, themes, featured_rank, legacy, views_external \
         from legacy.mx_projects order by pid"
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy projects")?;
    let mut c = ProjectCols::default();
    let mut members: BTreeMap<(String, i64), normalise::ProjectRole> = BTreeMap::new();
    let mut contacts: Vec<(String, i64)> = Vec::new();
    let mut external = Vec::new();
    for r in rows {
        let Some(id) = r.id else {
            ctx.report.issue("projects.missing_id", 1);
            continue;
        };
        if ctx.projects.contains(&id) {
            ctx.report.issue("projects.duplicate_id", 1);
            continue;
        }
        let m = normalise::project_members(
            r.admins.as_ref(),
            r.publishers.as_ref(),
            r.members.as_ref(),
            r.contacts.as_ref(),
        );
        let Some(boundary) = r.map_boundary_type else {
            exclude_project(ctx, &id, &m, r.views_external.as_ref());
            continue;
        };
        ctx.projects.insert(id.clone());
        let (title, d1) = normalise::i18n(r.title.as_ref());
        let (description, d2) = normalise::i18n(r.description.as_ref());
        if d1 + d2 > 0 {
            ctx.report.issue("projects.i18n_dropped", d1 + d2);
            ctx.exclude("projects", id.clone(), I18N_DROPPED);
        }
        let (countries, bad) = normalise::string_list(r.countries.as_ref());
        ctx.report.issue("projects.countries_invalid", bad);
        let states_views = match r.states_views {
            Some(v @ Value::Array(_)) => v,
            None | Some(Value::Null) => Value::Array(Vec::new()),
            Some(_) => {
                ctx.report.issue("projects.states_views_invalid", 1);
                Value::Array(Vec::new())
            }
        };
        ctx.report.issue("project_members.invalid", m.invalid);
        for (uid, role) in m.members {
            if let Some(user) = ctx.user_key(uid, "project_members", &id) {
                let e = members.entry((id.clone(), user)).or_insert(role);
                *e = (*e).max(role);
            }
        }
        for uid in m.contacts {
            if let Some(user) = ctx.user_key(uid, "project_contacts", &id) {
                contacts.push((id.clone(), user));
            }
        }
        external.push((id.clone(), r.views_external));
        c.creator
            .push(ctx.user_column(r.creator, "projects.creator", &id));
        c.id.push(id);
        c.short_id.push(r.id_old);
        c.alias.push(r.alias);
        c.title.push(title);
        c.description.push(description);
        c.active.push(r.active.unwrap_or(true));
        c.public.push(r.public.unwrap_or(false));
        c.allow_join.push(r.allow_join.unwrap_or(false));
        c.created.push(r.date_created);
        c.modified.push(r.date_modified);
        c.map_position.push(r.map_position.filter(|v| !v.is_null()));
        c.map_projection
            .push(r.map_projection.filter(|v| !v.is_null()));
        c.boundary.push(boundary);
        c.countries.push(Value::from(countries));
        c.topics.push(Value::from(r.themes.unwrap_or_default()));
        c.states_views.push(states_views);
        c.theme_ref.push(r.theme);
        c.logo.push(r.logo);
        c.org_name.push(r.org_name);
        c.org_contact_name.push(r.org_contact_name);
        c.org_contact_email.push(r.org_contact_email);
        c.terms.push(r.terms_of_use);
        c.rank.push(r.featured_rank);
        c.legacy.push(r.legacy.unwrap_or(false));
    }
    insert_projects(tx, &c).await?;
    contacts.sort();
    contacts.dedup();
    insert_memberships(tx, members, contacts).await?;
    Ok(external)
}

async fn insert_projects(tx: &mut Tx, c: &ProjectCols) -> Result<(), Error> {
    // Projects are few (tens); one batch is enough.
    sqlx::query!(
        "insert into projects (id, legacy_short_id, alias, title, description, \
         is_active, is_public, allow_join, creator_id, created_at, modified_at, \
         map_position, map_projection, map_boundary_type, countries, topics, \
         states_views, theme_ref, logo, org_name, org_contact_name, \
         org_contact_email, terms_of_use, featured_rank, is_legacy) \
         select id, short_id, alias, title, description, active, public, allow_join, \
           creator, created, modified, map_position, map_projection, boundary, \
           array(select jsonb_array_elements_text(countries)), \
           array(select jsonb_array_elements_text(topics)), \
           states_views, theme_ref, logo, org_name, org_contact_name, \
           org_contact_email, terms, rank, legacy \
         from unnest($1::text[], $2::text[], $3::text[], $4::jsonb[], $5::jsonb[], \
           $6::bool[], $7::bool[], $8::bool[], $9::bigint[], $10::timestamptz[], \
           $11::timestamptz[], $12::jsonb[], $13::jsonb[], $14::text[], $15::jsonb[], \
           $16::jsonb[], $17::jsonb[], $18::text[], $19::text[], $20::text[], \
           $21::text[], $22::text[], $23::text[], $24::int[], $25::bool[]) \
         as x (id, short_id, alias, title, description, active, public, allow_join, \
           creator, created, modified, map_position, map_projection, boundary, \
           countries, topics, states_views, theme_ref, logo, org_name, \
           org_contact_name, org_contact_email, terms, rank, legacy)",
        &c.id,
        &c.short_id as &[Option<String>],
        &c.alias as &[Option<String>],
        &c.title,
        &c.description,
        &c.active,
        &c.public,
        &c.allow_join,
        &c.creator as &[Option<i64>],
        &c.created as &[Ts],
        &c.modified as &[Ts],
        &c.map_position as &[Option<Value>],
        &c.map_projection as &[Option<Value>],
        &c.boundary,
        &c.countries,
        &c.topics,
        &c.states_views,
        &c.theme_ref as &[Option<String>],
        &c.logo as &[Option<String>],
        &c.org_name as &[Option<String>],
        &c.org_contact_name as &[Option<String>],
        &c.org_contact_email as &[Option<String>],
        &c.terms as &[Option<String>],
        &c.rank as &[Option<i32>],
        &c.legacy,
    )
    .execute(&mut **tx)
    .await
    .step("insert projects")?;
    Ok(())
}

async fn insert_memberships(
    tx: &mut Tx,
    members: BTreeMap<(String, i64), normalise::ProjectRole>,
    contacts: Vec<(String, i64)>,
) -> Result<(), Error> {
    let members: Vec<_> = members.into_iter().collect();
    for chunk in members.chunks(BATCH) {
        let project: Vec<String> = chunk.iter().map(|((p, _), _)| p.clone()).collect();
        let user: Vec<i64> = chunk.iter().map(|((_, u), _)| *u).collect();
        let role: Vec<String> = chunk.iter().map(|(_, r)| r.as_str().to_owned()).collect();
        sqlx::query!(
            "insert into project_members (project_id, user_id, role) \
             select p, u, r::project_role from unnest($1::text[], $2::bigint[], $3::text[]) \
             as x (p, u, r)",
            &project,
            &user,
            &role,
        )
        .execute(&mut **tx)
        .await
        .step("insert project members")?;
    }
    for chunk in contacts.chunks(BATCH) {
        let project: Vec<String> = chunk.iter().map(|(p, _)| p.clone()).collect();
        let user: Vec<i64> = chunk.iter().map(|(_, u)| *u).collect();
        sqlx::query!(
            "insert into project_contacts (project_id, user_id) \
             select * from unnest($1::text[], $2::bigint[])",
            &project,
            &user,
        )
        .execute(&mut **tx)
        .await
        .step("insert project contacts")?;
    }
    Ok(())
}

async fn load_themes(tx: &mut Tx, ctx: &mut Ctx<'_>) -> Result<(), Error> {
    let rows = sqlx::query!(
        "select id, id_project, creator, last_editor, date_modified, colors, dark, \
         tree, water, description, label from legacy.mx_themes order by pid"
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy themes")?;
    let mut seen = HashSet::new();
    for r in rows {
        let Some(id) = r.id else {
            ctx.report.issue("themes.missing_id", 1);
            continue;
        };
        let Some(colors @ Value::Object(_)) = r.colors else {
            ctx.exclude("themes", id.clone(), INVALID_THEME);
            ctx.exclude("themes.refs", id, INVALID_THEME);
            continue;
        };
        if !seen.insert(id.clone()) {
            ctx.report.issue("themes.duplicate_id", 1);
            continue;
        }
        let (label, d1) = normalise::i18n(r.label.as_ref());
        let (description, d2) = normalise::i18n(r.description.as_ref());
        if d1 + d2 > 0 {
            ctx.report.issue("themes.i18n_dropped", d1 + d2);
            ctx.exclude("themes", id.clone(), I18N_DROPPED);
        }
        let project = ctx.project(r.id_project, "themes.refs", &id);
        let creator = ctx.user_column(r.creator, "themes.refs", &id);
        let last_editor = ctx.user_column(r.last_editor, "themes.refs", &id);
        sqlx::query!(
            "insert into themes (id, project_id, creator_id, last_editor_id, modified_at, \
             label, description, colors, is_dark, has_tree, has_water) \
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
            id,
            project,
            creator,
            last_editor,
            r.date_modified,
            label,
            description,
            colors,
            r.dark.unwrap_or(false),
            r.tree.unwrap_or(false),
            r.water.unwrap_or(false),
        )
        .execute(&mut **tx)
        .await
        .step("insert themes")?;
    }
    Ok(())
}

/// Current items: the type of the latest version whose type is supported.
fn current_items(versions: &[(i32, String, Option<String>)], types: &[&str]) -> Vec<ItemRow> {
    let mut latest: BTreeMap<&str, (i32, &str)> = BTreeMap::new();
    for (pid, id, kind) in versions {
        let Some(kind) = kind.as_deref().filter(|k| types.contains(k)) else {
            continue;
        };
        let e = latest.entry(id).or_insert((*pid, kind));
        if *pid >= e.0 {
            *e = (*pid, kind);
        }
    }
    latest
        .into_iter()
        .map(|(id, (_, kind))| ItemRow {
            id: id.to_owned(),
            kind: kind.to_owned(),
        })
        .collect()
}

/// One legacy version (source or view), normalised.
struct Version {
    pid: i64,
    item: String,
    kind: String,
    project: Option<String>,
    editor: Option<i64>,
    modified: Ts,
    readers: Vec<String>,
    editor_groups: Vec<String>,
    reader_users: Vec<i64>,
    editor_users: Vec<i64>,
    data: Value,
}

/// A legacy version row, before normalisation.
struct RawVersion<'a> {
    pid: i32,
    item: String,
    kind: Option<String>,
    project: Option<String>,
    editor: Option<i32>,
    modified: Ts,
    readers: Option<&'a Value>,
    editors: Option<&'a Value>,
    data: Value,
}

/// Grant keys of a version (same format as `importer.expected`).
fn grant_keys(pid: i64, readers: &Access, editors: &Access) -> Vec<String> {
    let mut keys = Vec::new();
    for (mode, a) in [("r", readers), ("e", editors)] {
        keys.extend(a.groups.iter().map(|g| format!("{pid}|{mode}|{g}")));
        keys.extend(a.user_ids.iter().map(|u| format!("{pid}|{mode}u|{u}")));
    }
    keys
}

/// Names of the checks and issues of sources or views.
#[derive(Clone, Copy)]
struct Family {
    table: &'static str,
    types: &'static [&'static str],
    versions: &'static str,
    refs: &'static str,
    grants: &'static str,
    quarantined: &'static str,
    access_invalid: &'static str,
}

const SOURCES: Family = Family {
    table: "mx_sources",
    types: &["vector", "external", "join", "tabular"],
    versions: "source_versions",
    refs: "source_versions.refs",
    grants: "source_grants",
    quarantined: "source_versions.quarantined",
    access_invalid: "source_versions.access_invalid",
};

const VIEWS: Family = Family {
    table: "mx_views",
    types: &["vt", "rt", "sm", "cc"],
    versions: "view_versions",
    refs: "view_versions.refs",
    grants: "view_grants",
    quarantined: "view_versions.quarantined",
    access_invalid: "view_versions.access_invalid",
};

/// Normalise one legacy version, or quarantine it (`None`).
fn version(ctx: &mut Ctx<'_>, family: Family, raw: RawVersion<'_>) -> Option<Version> {
    let pid = i64::from(raw.pid);
    let key = raw.pid.to_string();
    let readers = normalise::access(raw.readers);
    let editors = normalise::access(raw.editors);
    ctx.report
        .issue(family.access_invalid, readers.invalid + editors.invalid);
    let Some(kind) = raw.kind.filter(|k| family.types.contains(&k.as_str())) else {
        ctx.report.issue(family.quarantined, 1);
        for chk in [family.versions, family.refs] {
            ctx.exclude(chk, key.clone(), UNSUPPORTED_TYPE);
        }
        for k in grant_keys(pid, &readers, &editors) {
            ctx.exclude(family.grants, k, UNSUPPORTED_TYPE);
        }
        return None;
    };
    let project = ctx.project(raw.project, family.refs, &key);
    let editor = ctx.user_column(raw.editor, family.refs, &key);
    let mut grant_users = |ids: Vec<i64>, mode: &str| -> Vec<i64> {
        let prefix = format!("{pid}|{mode}");
        let mut out: Vec<i64> = ids
            .into_iter()
            .filter_map(|u| ctx.user_key(u, family.grants, &prefix))
            .collect();
        out.sort_unstable();
        out.dedup();
        out
    };
    let reader_users = grant_users(readers.user_ids, "ru");
    let editor_users = grant_users(editors.user_ids, "eu");
    Some(Version {
        pid,
        item: raw.item,
        kind,
        project,
        editor,
        modified: raw.modified,
        readers: readers.groups,
        editor_groups: editors.groups,
        reader_users,
        editor_users,
        data: raw.data,
    })
}

async fn quarantine(tx: &mut Tx, family: Family, pids: &[i32]) -> Result<(), Error> {
    sqlx::query!(
        "insert into importer.quarantine (legacy_table, legacy_pid, reason) \
         select $1, pid, 'unsupported type' from unnest($2::int[]) as x (pid)",
        family.table,
        pids,
    )
    .execute(&mut **tx)
    .await
    .step("record quarantined versions")?;
    Ok(())
}

/// Version columns shared by the source and view batch inserts.
#[derive(Default)]
struct VersionCols {
    pid: Vec<i64>,
    item: Vec<String>,
    kind: Vec<String>,
    project: Vec<Option<String>>,
    editor: Vec<Option<i64>>,
    modified: Vec<Ts>,
    readers: Vec<Value>,
    editor_groups: Vec<Value>,
    data: Vec<Value>,
    reader_grants: (Vec<i64>, Vec<i64>),
    editor_grants: (Vec<i64>, Vec<i64>),
}

fn version_cols(chunk: Vec<Version>) -> VersionCols {
    let mut c = VersionCols::default();
    for v in chunk {
        for u in &v.reader_users {
            c.reader_grants.0.push(v.pid);
            c.reader_grants.1.push(*u);
        }
        for u in &v.editor_users {
            c.editor_grants.0.push(v.pid);
            c.editor_grants.1.push(*u);
        }
        c.pid.push(v.pid);
        c.item.push(v.item);
        c.kind.push(v.kind);
        c.project.push(v.project);
        c.editor.push(v.editor);
        c.modified.push(v.modified);
        c.readers.push(Value::from(v.readers));
        c.editor_groups.push(Value::from(v.editor_groups));
        c.data.push(v.data);
    }
    c
}

async fn insert_source_grants(tx: &mut Tx, c: &VersionCols) -> Result<(), Error> {
    sqlx::query!(
        "insert into source_version_readers (version_id, user_id) \
         select * from unnest($1::bigint[], $2::bigint[])",
        &c.reader_grants.0,
        &c.reader_grants.1,
    )
    .execute(&mut **tx)
    .await
    .step("insert source readers")?;
    sqlx::query!(
        "insert into source_version_editors (version_id, user_id) \
         select * from unnest($1::bigint[], $2::bigint[])",
        &c.editor_grants.0,
        &c.editor_grants.1,
    )
    .execute(&mut **tx)
    .await
    .step("insert source editors")?;
    Ok(())
}

async fn insert_view_grants(tx: &mut Tx, c: &VersionCols) -> Result<(), Error> {
    sqlx::query!(
        "insert into view_version_readers (version_id, user_id) \
         select * from unnest($1::bigint[], $2::bigint[])",
        &c.reader_grants.0,
        &c.reader_grants.1,
    )
    .execute(&mut **tx)
    .await
    .step("insert view readers")?;
    sqlx::query!(
        "insert into view_version_editors (version_id, user_id) \
         select * from unnest($1::bigint[], $2::bigint[])",
        &c.editor_grants.0,
        &c.editor_grants.1,
    )
    .execute(&mut **tx)
    .await
    .step("insert view editors")?;
    Ok(())
}

async fn insert_source_items(tx: &mut Tx, items: &[ItemRow]) -> Result<(), Error> {
    for chunk in items.chunks(BATCH) {
        let id: Vec<String> = chunk.iter().map(|i| i.id.clone()).collect();
        let kind: Vec<String> = chunk.iter().map(|i| i.kind.clone()).collect();
        sqlx::query!(
            "insert into sources (id, type) select * from unnest($1::text[], $2::text[])",
            &id,
            &kind,
        )
        .execute(&mut **tx)
        .await
        .step("insert sources")?;
    }
    Ok(())
}

async fn load_sources(tx: &mut Tx, ctx: &mut Ctx<'_>) -> Result<(), Error> {
    let rows = sqlx::query!(
        "select pid, id, editor, date_modified, data, type, project, readers, editors, \
         services, validated, global from legacy.mx_sources order by pid"
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy sources")?;
    let keys: Vec<(i32, String, Option<String>)> = rows
        .iter()
        .filter_map(|r| Some((r.pid?, r.id.clone()?, r.r#type.clone())))
        .collect();
    ctx.loaded.legacy_source_ids = keys.iter().map(|k| k.1.clone()).collect();
    let items = current_items(&keys, SOURCES.types);
    insert_source_items(tx, &items).await?;
    ctx.loaded.sources = items;

    let mut versions = Vec::new();
    let mut quarantined = Vec::new();
    for r in rows {
        let (Some(pid), Some(id)) = (r.pid, r.id) else {
            ctx.report.issue("source_versions.missing_id", 1);
            continue;
        };
        let (services, bad) = normalise::string_list(r.services.as_ref());
        ctx.report.issue("source_versions.services_invalid", bad);
        let data = normalise::source_data(r.data.unwrap_or(Value::Null));
        ctx.report
            .issue("source_versions.data_converted", data.converted);
        ctx.report
            .issue("source_versions.data_preserved", data.preserved);
        let raw = RawVersion {
            pid,
            item: id,
            kind: r.r#type,
            project: r.project,
            editor: r.editor,
            modified: r.date_modified,
            readers: r.readers.as_ref(),
            editors: r.editors.as_ref(),
            data: data.value,
        };
        match version(ctx, SOURCES, raw) {
            Some(v) => versions.push((
                v,
                Value::from(services),
                r.validated.unwrap_or(false),
                r.global.unwrap_or(false),
            )),
            None => quarantined.push(pid),
        }
    }
    quarantine(tx, SOURCES, &quarantined).await?;
    while !versions.is_empty() {
        let rest = versions.split_off(versions.len().min(BATCH));
        let chunk = std::mem::replace(&mut versions, rest);
        let mut services = Vec::new();
        let mut validated = Vec::new();
        let mut global = Vec::new();
        let mut plain = Vec::new();
        for (v, s, val, glob) in chunk {
            plain.push(v);
            services.push(s);
            validated.push(val);
            global.push(glob);
        }
        let c = version_cols(plain);
        sqlx::query!(
            "insert into source_versions (id, source_id, type, project_id, editor_id, \
             modified_at, readers, editor_groups, services, is_validated, is_global, data) \
             select pid, item, kind, project, editor, modified, \
               array(select jsonb_array_elements_text(readers))::text[], \
               array(select jsonb_array_elements_text(editor_groups))::text[], \
               array(select jsonb_array_elements_text(services)), validated, global, data \
             from unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::bigint[], \
               $6::timestamptz[], $7::jsonb[], $8::jsonb[], $9::jsonb[], $10::bool[], \
               $11::bool[], $12::jsonb[]) \
             as x (pid, item, kind, project, editor, modified, readers, editor_groups, \
               services, validated, global, data)",
            &c.pid,
            &c.item,
            &c.kind,
            &c.project as &[Option<String>],
            &c.editor as &[Option<i64>],
            &c.modified as &[Ts],
            &c.readers,
            &c.editor_groups,
            &services,
            &validated,
            &global,
            &c.data,
        )
        .execute(&mut **tx)
        .await
        .step("insert source versions")?;
        insert_source_grants(tx, &c).await?;
    }
    Ok(())
}

async fn load_views(tx: &mut Tx, ctx: &mut Ctx<'_>) -> Result<HashSet<String>, Error> {
    let rows = sqlx::query!(
        "select pid, id, editor, date_modified, data, type, project, readers, editors \
         from legacy.mx_views order by pid"
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy views")?;
    let keys: Vec<(i32, String, Option<String>)> = rows
        .iter()
        .filter_map(|r| Some((r.pid?, r.id.clone()?, r.r#type.clone())))
        .collect();
    let items = current_items(&keys, VIEWS.types);
    for chunk in items.chunks(BATCH) {
        let id: Vec<String> = chunk.iter().map(|i| i.id.clone()).collect();
        let kind: Vec<String> = chunk.iter().map(|i| i.kind.clone()).collect();
        sqlx::query!(
            "insert into views (id, type) select * from unnest($1::text[], $2::text[])",
            &id,
            &kind,
        )
        .execute(&mut **tx)
        .await
        .step("insert views")?;
    }
    let view_ids: HashSet<String> = items.into_iter().map(|i| i.id).collect();

    let mut versions = Vec::new();
    let mut quarantined = Vec::new();
    for r in rows {
        let (Some(pid), Some(id)) = (r.pid, r.id) else {
            ctx.report.issue("view_versions.missing_id", 1);
            continue;
        };
        let data = normalise::view_data(r.data.unwrap_or(Value::Null));
        ctx.report
            .issue("view_versions.data_converted", data.converted);
        ctx.report
            .issue("view_versions.data_preserved", data.preserved);
        let raw = RawVersion {
            pid,
            item: id,
            kind: r.r#type,
            project: r.project,
            editor: r.editor,
            modified: r.date_modified,
            readers: r.readers.as_ref(),
            editors: r.editors.as_ref(),
            data: data.value,
        };
        match version(ctx, VIEWS, raw) {
            Some(v) => versions.push(v),
            None => quarantined.push(pid),
        }
    }
    quarantine(tx, VIEWS, &quarantined).await?;
    while !versions.is_empty() {
        let rest = versions.split_off(versions.len().min(BATCH));
        let c = version_cols(std::mem::replace(&mut versions, rest));
        sqlx::query!(
            "insert into view_versions (id, view_id, type, project_id, editor_id, \
             modified_at, readers, editor_groups, data) \
             select pid, item, kind, project, editor, modified, \
               array(select jsonb_array_elements_text(readers))::text[], \
               array(select jsonb_array_elements_text(editor_groups))::text[], data \
             from unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::bigint[], \
               $6::timestamptz[], $7::jsonb[], $8::jsonb[], $9::jsonb[]) \
             as x (pid, item, kind, project, editor, modified, readers, editor_groups, data)",
            &c.pid,
            &c.item,
            &c.kind,
            &c.project as &[Option<String>],
            &c.editor as &[Option<i64>],
            &c.modified as &[Ts],
            &c.readers,
            &c.editor_groups,
            &c.data,
        )
        .execute(&mut **tx)
        .await
        .step("insert view versions")?;
        insert_view_grants(tx, &c).await?;
    }
    Ok(view_ids)
}

async fn load_external_views(
    tx: &mut Tx,
    ctx: &mut Ctx<'_>,
    lists: Vec<(String, Option<Value>)>,
    views: &HashSet<String>,
) -> Result<(), Error> {
    let mut project = Vec::new();
    let mut view = Vec::new();
    let mut position: Vec<i32> = Vec::new();
    for (project_id, list) in lists {
        let (list, bad) = normalise::string_list(list.as_ref());
        ctx.report.issue("project_external_views.invalid", bad);
        let mut seen = HashSet::new();
        let mut n = 0;
        for view_id in list {
            if !views.contains(&view_id) {
                ctx.report.issue("project_external_views.view_dangling", 1);
                ctx.exclude(
                    "project_external_views",
                    format!("{project_id}|{view_id}"),
                    DANGLING_VIEW,
                );
                continue;
            }
            if !seen.insert(view_id.clone()) {
                continue;
            }
            project.push(project_id.clone());
            view.push(view_id);
            position.push(n);
            n += 1;
        }
    }
    sqlx::query!(
        "insert into project_external_views (project_id, view_id, position) \
         select * from unnest($1::text[], $2::text[], $3::int[])",
        &project,
        &view,
        &position,
    )
    .execute(&mut **tx)
    .await
    .step("insert external views")?;
    Ok(())
}

/// Translations, countries, GEMET and config: copied server-side by typed
/// INSERT ... SELECT.
async fn reference_tables(tx: &mut Tx) -> Result<(), Error> {
    sqlx::query!(
        "insert into translations (id, language, value) \
         select t.id, l.language, l.value from legacy.mx_dict_translate t \
         cross join lateral (values ('en', t.en), ('fr', t.fr), ('es', t.es), \
           ('ru', t.ru), ('zh', t.zh), ('de', t.de), ('bn', t.bn), ('fa', t.fa), \
           ('ps', t.ps), ('ar', t.ar)) as l (language, value) \
         where t.id is not null and l.value is not null"
    )
    .execute(&mut **tx)
    .await
    .step("insert translations")?;
    sqlx::query!(
        "insert into countries (gid, iso3, name, status, disp_area, m49_region_code, \
         m49_subregion_code, m49_intermediate_region_code, geom) \
         select gid, iso3code, adm0_name, status, disp_area, m49_region_code, \
         m49_subregion_code, m49_intermediate_region_code, geom \
         from legacy.mx_countries where gid is not null"
    )
    .execute(&mut **tx)
    .await
    .step("insert countries")?;
    sqlx::query!(
        "insert into gemet_terms (id, concept, concept_id, language, label, definition) \
         select id, concept, concept_id, language, label, definition \
         from legacy.mx_gemet where id is not null"
    )
    .execute(&mut **tx)
    .await
    .step("insert gemet")?;
    sqlx::query!(
        "insert into config (key, data, modified_at) \
         select key, data, date_modified from legacy.mx_config \
         where key is not null and data is not null"
    )
    .execute(&mut **tx)
    .await
    .step("insert config")?;
    Ok(())
}

/// Legacy tables not imported in this slice, counted for the report.
async fn skipped_tables(tx: &mut Tx, report: &mut Report) -> Result<(), Error> {
    let r = sqlx::query!(
        r#"select
             (select count(*) from legacy.mx_patches) as "patches!",
             (select count(*) from legacy.mx_views_tiles_check) as "tiles_check!",
             (select count(*) from legacy.mx_logs) as "logs!",
             (select count(*) from legacy.mx_ip) as "ip!",
             (select count(*) from legacy.mx_pycsw_records) as "pycsw!""#
    )
    .fetch_one(&mut **tx)
    .await
    .step("count skipped legacy tables")?;
    report.skipped_tables = vec![
        ("mx_patches", r.patches),
        ("mx_views_tiles_check", r.tiles_check),
        ("mx_logs", r.logs),
        ("mx_ip", r.ip),
        ("mx_pycsw_records", r.pycsw),
    ];
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn current_item_is_latest_supported_version() {
        let versions = vec![
            (1, "a".to_owned(), Some("vt".to_owned())),
            (5, "a".to_owned(), Some("rt".to_owned())),
            (6, "a".to_owned(), Some("zz".to_owned())),
            (3, "b".to_owned(), Some("zz".to_owned())),
            (4, "c".to_owned(), None),
        ];
        let items = current_items(&versions, &["vt", "rt"]);
        assert_eq!(
            items,
            vec![ItemRow {
                id: "a".into(),
                kind: "rt".into()
            }]
        );
    }

    #[test]
    fn user_refs_resolve_merges_and_dangling() {
        let mut users = Users::default();
        users.ids.extend([1, 2]);
        users.remap.insert(7, 1);
        assert_eq!(users.resolve(2), UserRef::Kept(2));
        assert_eq!(users.resolve(7), UserRef::Remapped(1));
        assert_eq!(users.resolve(9), UserRef::Dangling);
    }

    #[test]
    fn grant_keys_follow_the_reconciliation_format() {
        let readers = normalise::access(Some(&serde_json::json!(["public", 12, "13"])));
        let editors = normalise::access(Some(&serde_json::json!(["self"])));
        assert_eq!(
            grant_keys(5, &readers, &editors),
            vec!["5|r|public", "5|ru|12", "5|ru|13", "5|e|self"]
        );
    }

    #[test]
    fn version_remaps_merged_and_drops_dangling_grant_users() {
        let mut report = Report::default();
        let mut users = Users::default();
        users.ids.extend([1, 2]);
        users.remap.insert(7, 1);
        let mut ctx = Ctx {
            report: &mut report,
            loaded: Loaded::default(),
            users,
            projects: HashSet::new(),
        };
        let readers = serde_json::json!(["public", 2, "7", "99"]);
        let editors = serde_json::json!(["self", "2"]);
        let raw = RawVersion {
            pid: 10,
            item: "v".into(),
            kind: Some("vt".into()),
            project: None,
            editor: Some(7),
            modified: None,
            readers: Some(&readers),
            editors: Some(&editors),
            data: serde_json::json!({}),
        };
        let v = version(&mut ctx, VIEWS, raw).expect("supported");
        assert_eq!(v.reader_users, vec![1, 2]);
        assert_eq!(v.editor_users, vec![2]);
        assert_eq!(v.editor, Some(1));
        let ex = &ctx.loaded.exclusions;
        assert_eq!(
            ex.get(&("view_grants", "10|ru|99".into())),
            Some(&DANGLING_USER)
        );
        assert_eq!(ex.get(&("view_grants", "10|ru|7".into())), Some(&REMAPPED));
        assert_eq!(
            ex.get(&("view_versions.refs", "10".into())),
            Some(&REMAPPED)
        );
    }

    #[test]
    fn unsupported_version_is_quarantined_with_its_keys() {
        let mut report = Report::default();
        let mut ctx = Ctx {
            report: &mut report,
            loaded: Loaded::default(),
            users: Users::default(),
            projects: HashSet::new(),
        };
        let readers = serde_json::json!(["public"]);
        let raw = RawVersion {
            pid: 3,
            item: "s".into(),
            kind: Some("raster".into()),
            project: None,
            editor: None,
            modified: None,
            readers: Some(&readers),
            editors: None,
            data: serde_json::json!({}),
        };
        assert!(version(&mut ctx, SOURCES, raw).is_none());
        let ex = &ctx.loaded.exclusions;
        assert_eq!(
            ex.get(&("source_versions", "3".into())),
            Some(&UNSUPPORTED_TYPE)
        );
        assert_eq!(
            ex.get(&("source_grants", "3|r|public".into())),
            Some(&UNSUPPORTED_TYPE)
        );
        assert_eq!(report.issues.get("source_versions.quarantined"), Some(&1));
    }

    #[test]
    fn naive_timestamps_are_utc() {
        let date = time::Date::from_calendar_date(2020, time::Month::January, 2).expect("date");
        let t = PrimitiveDateTime::new(date, time::Time::from_hms(3, 4, 5).expect("time"));
        let u = utc(Some(t)).expect("some");
        assert_eq!(u.offset(), time::UtcOffset::UTC);
        assert_eq!((u.hour(), u.day()), (3, 2));
    }
}
