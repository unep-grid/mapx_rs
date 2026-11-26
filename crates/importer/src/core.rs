// SPDX-License-Identifier: GPL-3.0-or-later
//! Core entities: truncate and reload in one transaction, then verify.
//!
//! Legacy rows are read from the typed foreign tables of the `legacy`
//! schema, normalised in Rust (`crate::normalise`) and written with typed
//! queries. The normalised rows are kept to compare them with what the
//! target returns after commit (counts and SHA-256 digests).

use std::collections::{BTreeMap, HashSet};

use serde::Serialize;
use serde_json::Value;
use sqlx::{PgPool, Postgres, Transaction};
use time::{OffsetDateTime, PrimitiveDateTime};

use crate::normalise::{self, Access};
use crate::report::{Check, Entity, Report, digest};
use crate::{Error, Step};

type Tx = Transaction<'static, Postgres>;
type Ts = Option<OffsetDateTime>;

#[derive(Debug, Clone, PartialEq, Serialize)]
struct UserRow {
    id: i64,
    email: String,
    is_validated: bool,
    validated_at: Ts,
    is_hidden: bool,
    hidden_at: Ts,
    last_visit_at: Ts,
    language: Option<String>,
    preferences: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[allow(clippy::struct_excessive_bools)] // mirrors the table columns
struct ProjectRow {
    id: String,
    legacy_short_id: Option<String>,
    alias: Option<String>,
    title: Value,
    description: Value,
    is_active: bool,
    is_public: bool,
    allow_join: bool,
    creator_id: Option<i64>,
    created_at: Ts,
    modified_at: Ts,
    map_position: Option<Value>,
    map_projection: Option<Value>,
    map_boundary_type: String,
    countries: Vec<String>,
    topics: Vec<String>,
    states_views: Value,
    theme_ref: Option<String>,
    logo: Option<String>,
    org_name: Option<String>,
    org_contact_name: Option<String>,
    org_contact_email: Option<String>,
    terms_of_use: Option<String>,
    featured_rank: Option<i32>,
    is_legacy: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
struct MemberRow {
    project_id: String,
    user_id: i64,
    role: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
struct ContactRow {
    project_id: String,
    user_id: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[allow(clippy::struct_excessive_bools)] // mirrors the table columns
struct ThemeRow {
    id: String,
    project_id: Option<String>,
    creator_id: Option<i64>,
    last_editor_id: Option<i64>,
    modified_at: Ts,
    label: Value,
    description: Value,
    colors: Value,
    is_dark: bool,
    has_tree: bool,
    has_water: bool,
}

/// A source or a view: stable id and type.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub(crate) struct ItemRow {
    pub(crate) id: String,
    pub(crate) kind: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
struct SourceVersionRow {
    id: i64,
    source_id: String,
    project_id: Option<String>,
    editor_id: Option<i64>,
    modified_at: Ts,
    readers: Vec<String>,
    editor_groups: Vec<String>,
    services: Vec<String>,
    is_validated: bool,
    is_global: bool,
    data: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
struct ViewVersionRow {
    id: i64,
    view_id: String,
    project_id: Option<String>,
    editor_id: Option<i64>,
    modified_at: Ts,
    readers: Vec<String>,
    editor_groups: Vec<String>,
    data: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
struct EditorRow {
    version_id: i64,
    user_id: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
struct ExternalViewRow {
    project_id: String,
    view_id: String,
    position: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
struct TranslationRow {
    id: String,
    language: String,
    value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
struct CountryRow {
    gid: i64,
    iso3: Option<String>,
    name: Option<String>,
    status: Option<String>,
    disp_area: Option<String>,
    m49_region_code: Option<String>,
    m49_subregion_code: Option<String>,
    m49_intermediate_region_code: Option<String>,
    geom_md5: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
struct GemetRow {
    id: i64,
    concept: Option<i32>,
    concept_id: Option<i32>,
    language: Option<String>,
    label: Option<String>,
    definition: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
struct ConfigRow {
    key: String,
    data: Value,
    modified_at: Ts,
}

/// Normalised legacy content, as written to the target.
#[derive(Debug, Default)]
pub(crate) struct Loaded {
    users: Vec<UserRow>,
    projects: Vec<ProjectRow>,
    members: Vec<MemberRow>,
    contacts: Vec<ContactRow>,
    themes: Vec<ThemeRow>,
    pub(crate) sources: Vec<ItemRow>,
    source_versions: Vec<SourceVersionRow>,
    source_editors: Vec<EditorRow>,
    views: Vec<ItemRow>,
    view_versions: Vec<ViewVersionRow>,
    view_editors: Vec<EditorRow>,
    external_views: Vec<ExternalViewRow>,
    translations: Vec<TranslationRow>,
    countries: Vec<CountryRow>,
    gemet: Vec<GemetRow>,
    config: Vec<ConfigRow>,
    /// Legacy rows left out, per target table.
    skipped: BTreeMap<&'static str, usize>,
}

fn utc(ts: Option<PrimitiveDateTime>) -> Ts {
    ts.map(PrimitiveDateTime::assume_utc)
}

fn count(n: usize) -> i64 {
    i64::try_from(n).unwrap_or(i64::MAX)
}

/// Truncate the core tables and reload them from the legacy database.
pub(crate) async fn load(target: &PgPool, report: &mut Report) -> Result<Loaded, Error> {
    let mut tx = target.begin().await.step("begin core transaction")?;
    sqlx::query!(
        "truncate users, projects, project_members, project_contacts, themes, \
         sources, source_versions, source_version_editors, views, view_versions, \
         view_version_editors, project_external_views, translations, countries, \
         gemet_terms, config restart identity"
    )
    .execute(&mut *tx)
    .await
    .step("truncate core tables")?;

    let mut loaded = Loaded::default();
    users(&mut tx, &mut loaded, report).await?;
    projects(&mut tx, &mut loaded, report).await?;
    themes(&mut tx, &mut loaded, report).await?;
    sources(&mut tx, &mut loaded, report).await?;
    views(&mut tx, &mut loaded, report).await?;
    external_views(&mut tx, &mut loaded, report).await?;
    reference_tables(&mut tx, &mut loaded).await?;
    skipped_tables(&mut tx, report).await?;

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
    Ok(loaded)
}

async fn users(tx: &mut Tx, loaded: &mut Loaded, report: &mut Report) -> Result<(), Error> {
    let rows = sqlx::query!(
        "select id, email, validated, hidden, date_validated, date_hidden, \
         date_last_visit, data from legacy.mx_users order by id"
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy users")?;
    let mut seen = HashSet::new();
    for r in rows {
        let (Some(id), Some(email)) = (r.id, r.email.filter(|e| !e.trim().is_empty())) else {
            *loaded.skipped.entry("users").or_default() += 1;
            continue;
        };
        if !seen.insert(email.to_lowercase()) {
            *loaded.skipped.entry("users").or_default() += 1;
            report.issue("users.duplicate_email", 1);
            continue;
        }
        let user = r.data.as_ref().and_then(|d| d.get("user"));
        let preferences = user
            .and_then(|u| u.get("preferences"))
            .filter(|p| p.is_object())
            .cloned()
            .unwrap_or_else(|| Value::Object(serde_json::Map::new()));
        let language = preferences
            .get("language")
            .or_else(|| user.and_then(|u| u.pointer("/cache/last_language")))
            .and_then(Value::as_str)
            .map(str::to_owned);
        loaded.users.push(UserRow {
            id: i64::from(id),
            email,
            is_validated: r.validated.unwrap_or(false),
            validated_at: utc(r.date_validated),
            is_hidden: r.hidden.unwrap_or(false),
            hidden_at: utc(r.date_hidden),
            last_visit_at: utc(r.date_last_visit),
            language,
            preferences,
        });
    }
    for u in &loaded.users {
        sqlx::query!(
            "insert into users (id, email, is_validated, validated_at, is_hidden, \
             hidden_at, last_visit_at, language, preferences) \
             values ($1, $2::text, $3, $4, $5, $6, $7, $8, $9)",
            u.id,
            u.email,
            u.is_validated,
            u.validated_at,
            u.is_hidden,
            u.hidden_at,
            u.last_visit_at,
            u.language,
            u.preferences,
        )
        .execute(&mut **tx)
        .await
        .step("insert users")?;
    }
    Ok(())
}

fn user_set(loaded: &Loaded) -> HashSet<i64> {
    loaded.users.iter().map(|u| u.id).collect()
}

/// Keep a legacy user reference if the user exists, else count it.
fn user_fk(
    id: Option<i32>,
    users: &HashSet<i64>,
    report: &mut Report,
    key: &'static str,
) -> Option<i64> {
    let id = i64::from(id?);
    if users.contains(&id) {
        Some(id)
    } else {
        report.issue(key, 1);
        None
    }
}

async fn projects(tx: &mut Tx, loaded: &mut Loaded, report: &mut Report) -> Result<(), Error> {
    let rows = sqlx::query!(
        "select pid, id, id_old, title, description, active, public, admins, members, \
         publishers, map_position, countries, creator, date_created, date_modified, \
         alias, allow_join, contacts, states_views, map_projection, theme, logo, \
         org_name, org_contact_name, org_contact_email, terms_of_use, \
         map_boundary_type, themes, featured_rank, legacy \
         from legacy.mx_projects order by pid"
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy projects")?;
    let users = user_set(loaded);
    let mut seen = HashSet::new();
    for r in rows {
        let (Some(id), Some(map_boundary_type)) = (r.id, r.map_boundary_type) else {
            *loaded.skipped.entry("projects").or_default() += 1;
            continue;
        };
        if !seen.insert(id.clone()) {
            *loaded.skipped.entry("projects").or_default() += 1;
            continue;
        }
        let (title, d1) = normalise::i18n(r.title.as_ref());
        let (description, d2) = normalise::i18n(r.description.as_ref());
        report.issue("projects.i18n_dropped", d1 + d2);
        let (countries, bad) = normalise::string_list(r.countries.as_ref());
        report.issue("projects.countries_invalid", bad);
        let states_views = match r.states_views {
            Some(v @ Value::Array(_)) => v,
            None | Some(Value::Null) => Value::Array(Vec::new()),
            Some(_) => {
                report.issue("projects.states_views_invalid", 1);
                Value::Array(Vec::new())
            }
        };
        let m = normalise::project_members(
            r.admins.as_ref(),
            r.publishers.as_ref(),
            r.members.as_ref(),
            r.contacts.as_ref(),
        );
        report.issue("project_members.invalid", m.invalid);
        for (user_id, role) in m.members {
            if users.contains(&user_id) {
                loaded.members.push(MemberRow {
                    project_id: id.clone(),
                    user_id,
                    role: role.as_str().to_owned(),
                });
            } else {
                report.issue("project_members.user_dangling", 1);
            }
        }
        for user_id in m.contacts {
            if users.contains(&user_id) {
                loaded.contacts.push(ContactRow {
                    project_id: id.clone(),
                    user_id,
                });
            } else {
                report.issue("project_contacts.user_dangling", 1);
            }
        }
        loaded.projects.push(ProjectRow {
            creator_id: user_fk(r.creator, &users, report, "projects.creator_dangling"),
            id,
            legacy_short_id: r.id_old,
            alias: r.alias,
            title,
            description,
            is_active: r.active.unwrap_or(true),
            is_public: r.public.unwrap_or(false),
            allow_join: r.allow_join.unwrap_or(false),
            created_at: r.date_created,
            modified_at: r.date_modified,
            map_position: r.map_position.filter(|v| !v.is_null()),
            map_projection: r.map_projection.filter(|v| !v.is_null()),
            map_boundary_type,
            countries,
            topics: r.themes.unwrap_or_default(),
            states_views,
            theme_ref: r.theme,
            logo: r.logo,
            org_name: r.org_name,
            org_contact_name: r.org_contact_name,
            org_contact_email: r.org_contact_email,
            terms_of_use: r.terms_of_use,
            featured_rank: r.featured_rank,
            is_legacy: r.legacy.unwrap_or(false),
        });
    }
    insert_projects(tx, loaded).await
}

async fn insert_projects(tx: &mut Tx, loaded: &Loaded) -> Result<(), Error> {
    for p in &loaded.projects {
        sqlx::query!(
            "insert into projects (id, legacy_short_id, alias, title, description, \
             is_active, is_public, allow_join, creator_id, created_at, modified_at, \
             map_position, map_projection, map_boundary_type, countries, topics, \
             states_views, theme_ref, logo, org_name, org_contact_name, \
             org_contact_email, terms_of_use, featured_rank, is_legacy) \
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, \
             $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)",
            p.id,
            p.legacy_short_id,
            p.alias,
            p.title,
            p.description,
            p.is_active,
            p.is_public,
            p.allow_join,
            p.creator_id,
            p.created_at,
            p.modified_at,
            p.map_position,
            p.map_projection,
            p.map_boundary_type,
            &p.countries,
            &p.topics,
            p.states_views,
            p.theme_ref,
            p.logo,
            p.org_name,
            p.org_contact_name,
            p.org_contact_email,
            p.terms_of_use,
            p.featured_rank,
            p.is_legacy,
        )
        .execute(&mut **tx)
        .await
        .step("insert projects")?;
    }
    for m in &loaded.members {
        sqlx::query!(
            "insert into project_members (project_id, user_id, role) \
             values ($1, $2, ($3::text)::project_role)",
            m.project_id,
            m.user_id,
            m.role,
        )
        .execute(&mut **tx)
        .await
        .step("insert project members")?;
    }
    for c in &loaded.contacts {
        sqlx::query!(
            "insert into project_contacts (project_id, user_id) values ($1, $2)",
            c.project_id,
            c.user_id,
        )
        .execute(&mut **tx)
        .await
        .step("insert project contacts")?;
    }
    Ok(())
}

fn project_fk(
    id: Option<String>,
    projects: &HashSet<String>,
    report: &mut Report,
    key: &'static str,
) -> Option<String> {
    let id = id?;
    if projects.contains(&id) {
        Some(id)
    } else {
        report.issue(key, 1);
        None
    }
}

fn project_set(loaded: &Loaded) -> HashSet<String> {
    loaded.projects.iter().map(|p| p.id.clone()).collect()
}

async fn themes(tx: &mut Tx, loaded: &mut Loaded, report: &mut Report) -> Result<(), Error> {
    let rows = sqlx::query!(
        "select id, id_project, creator, last_editor, date_modified, colors, dark, \
         tree, water, description, label from legacy.mx_themes order by pid"
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy themes")?;
    let users = user_set(loaded);
    let projects = project_set(loaded);
    let mut seen = HashSet::new();
    for r in rows {
        let (Some(id), Some(colors @ Value::Object(_))) = (r.id, r.colors) else {
            *loaded.skipped.entry("themes").or_default() += 1;
            continue;
        };
        if !seen.insert(id.clone()) {
            *loaded.skipped.entry("themes").or_default() += 1;
            continue;
        }
        let (label, d1) = normalise::i18n(r.label.as_ref());
        let (description, d2) = normalise::i18n(r.description.as_ref());
        report.issue("themes.i18n_dropped", d1 + d2);
        loaded.themes.push(ThemeRow {
            id,
            project_id: project_fk(r.id_project, &projects, report, "themes.project_dangling"),
            creator_id: user_fk(r.creator, &users, report, "themes.creator_dangling"),
            last_editor_id: user_fk(r.last_editor, &users, report, "themes.last_editor_dangling"),
            modified_at: r.date_modified,
            label,
            description,
            colors,
            is_dark: r.dark.unwrap_or(false),
            has_tree: r.tree.unwrap_or(false),
            has_water: r.water.unwrap_or(false),
        });
    }
    for t in &loaded.themes {
        sqlx::query!(
            "insert into themes (id, project_id, creator_id, last_editor_id, modified_at, \
             label, description, colors, is_dark, has_tree, has_water) \
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
            t.id,
            t.project_id,
            t.creator_id,
            t.last_editor_id,
            t.modified_at,
            t.label,
            t.description,
            t.colors,
            t.is_dark,
            t.has_tree,
            t.has_water,
        )
        .execute(&mut **tx)
        .await
        .step("insert themes")?;
    }
    Ok(())
}

/// Stable items from versions: the type of the latest version (highest pid).
fn items_from_versions(
    versions: &[(i32, String, Option<String>)],
    types: &[&str],
) -> (Vec<ItemRow>, HashSet<String>) {
    let mut latest: BTreeMap<&str, (i32, Option<&str>)> = BTreeMap::new();
    for (pid, id, kind) in versions {
        let e = latest.entry(id).or_insert((*pid, kind.as_deref()));
        if *pid >= e.0 {
            *e = (*pid, kind.as_deref());
        }
    }
    let mut items = Vec::new();
    let mut invalid = HashSet::new();
    for (id, (_, kind)) in latest {
        match kind.filter(|k| types.contains(k)) {
            Some(k) => items.push(ItemRow {
                id: id.to_owned(),
                kind: k.to_owned(),
            }),
            None => {
                invalid.insert(id.to_owned());
            }
        }
    }
    (items, invalid)
}

fn access_split(value: Option<&Value>, report: &mut Report, key: &'static str) -> Access {
    let a = normalise::access(value);
    report.issue(key, a.invalid);
    a
}

async fn sources(tx: &mut Tx, loaded: &mut Loaded, report: &mut Report) -> Result<(), Error> {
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
    let (items, invalid) = items_from_versions(&keys, &["vector", "external", "join", "tabular"]);
    report.issue("sources.invalid_type", invalid.len());
    let valid: HashSet<String> = items.iter().map(|i| i.id.clone()).collect();
    loaded.sources = items;
    let users = user_set(loaded);
    let projects = project_set(loaded);
    for r in rows {
        let (Some(pid), Some(id)) = (r.pid, r.id) else {
            *loaded.skipped.entry("source_versions").or_default() += 1;
            continue;
        };
        if !valid.contains(&id) {
            *loaded.skipped.entry("source_versions").or_default() += 1;
            continue;
        }
        let readers = access_split(
            r.readers.as_ref(),
            report,
            "source_versions.readers_invalid",
        );
        let editors = access_split(
            r.editors.as_ref(),
            report,
            "source_versions.editors_invalid",
        );
        report.issue(
            "source_versions.readers_user_ids_dropped",
            readers.user_ids.len(),
        );
        let (services, bad) = normalise::string_list(r.services.as_ref());
        report.issue("source_versions.services_invalid", bad);
        let data = normalise::source_data(r.data.unwrap_or(Value::Null));
        report.issue("source_versions.data_converted", data.converted);
        report.issue("source_versions.data_preserved", data.preserved);
        let version = i64::from(pid);
        for user_id in editors.user_ids {
            if users.contains(&user_id) {
                loaded.source_editors.push(EditorRow {
                    version_id: version,
                    user_id,
                });
            } else {
                report.issue("source_version_editors.user_dangling", 1);
            }
        }
        loaded.source_versions.push(SourceVersionRow {
            id: version,
            source_id: id,
            project_id: project_fk(
                r.project,
                &projects,
                report,
                "source_versions.project_dangling",
            ),
            editor_id: user_fk(r.editor, &users, report, "source_versions.editor_dangling"),
            modified_at: r.date_modified,
            readers: readers.groups,
            editor_groups: editors.groups,
            services,
            is_validated: r.validated.unwrap_or(false),
            is_global: r.global.unwrap_or(false),
            data: data.value,
        });
    }
    insert_sources(tx, loaded).await
}

async fn insert_sources(tx: &mut Tx, loaded: &Loaded) -> Result<(), Error> {
    for s in &loaded.sources {
        sqlx::query!(
            "insert into sources (id, type) values ($1, $2)",
            s.id,
            s.kind
        )
        .execute(&mut **tx)
        .await
        .step("insert sources")?;
    }
    for v in &loaded.source_versions {
        sqlx::query!(
            "insert into source_versions (id, source_id, project_id, editor_id, \
             modified_at, readers, editor_groups, services, is_validated, is_global, data) \
             values ($1, $2, $3, $4, $5, $6::text[], $7::text[], $8, $9, $10, $11)",
            v.id,
            v.source_id,
            v.project_id,
            v.editor_id,
            v.modified_at,
            &v.readers,
            &v.editor_groups,
            &v.services,
            v.is_validated,
            v.is_global,
            v.data,
        )
        .execute(&mut **tx)
        .await
        .step("insert source versions")?;
    }
    for e in &loaded.source_editors {
        sqlx::query!(
            "insert into source_version_editors (version_id, user_id) values ($1, $2)",
            e.version_id,
            e.user_id,
        )
        .execute(&mut **tx)
        .await
        .step("insert source editors")?;
    }
    Ok(())
}

async fn views(tx: &mut Tx, loaded: &mut Loaded, report: &mut Report) -> Result<(), Error> {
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
    let (items, invalid) = items_from_versions(&keys, &["vt", "rt", "sm", "cc"]);
    report.issue("views.invalid_type", invalid.len());
    let valid: HashSet<String> = items.iter().map(|i| i.id.clone()).collect();
    loaded.views = items;
    let users = user_set(loaded);
    let projects = project_set(loaded);
    for r in rows {
        let (Some(pid), Some(id)) = (r.pid, r.id) else {
            *loaded.skipped.entry("view_versions").or_default() += 1;
            continue;
        };
        if !valid.contains(&id) {
            *loaded.skipped.entry("view_versions").or_default() += 1;
            continue;
        }
        let readers = access_split(r.readers.as_ref(), report, "view_versions.readers_invalid");
        let editors = access_split(r.editors.as_ref(), report, "view_versions.editors_invalid");
        report.issue(
            "view_versions.readers_user_ids_dropped",
            readers.user_ids.len(),
        );
        let data = normalise::view_data(r.data.unwrap_or(Value::Null));
        report.issue("view_versions.data_converted", data.converted);
        report.issue("view_versions.data_preserved", data.preserved);
        let version = i64::from(pid);
        for user_id in editors.user_ids {
            if users.contains(&user_id) {
                loaded.view_editors.push(EditorRow {
                    version_id: version,
                    user_id,
                });
            } else {
                report.issue("view_version_editors.user_dangling", 1);
            }
        }
        loaded.view_versions.push(ViewVersionRow {
            id: version,
            view_id: id,
            project_id: project_fk(
                r.project,
                &projects,
                report,
                "view_versions.project_dangling",
            ),
            editor_id: user_fk(r.editor, &users, report, "view_versions.editor_dangling"),
            modified_at: r.date_modified,
            readers: readers.groups,
            editor_groups: editors.groups,
            data: data.value,
        });
    }
    for v in &loaded.views {
        sqlx::query!("insert into views (id, type) values ($1, $2)", v.id, v.kind)
            .execute(&mut **tx)
            .await
            .step("insert views")?;
    }
    for v in &loaded.view_versions {
        sqlx::query!(
            "insert into view_versions (id, view_id, project_id, editor_id, modified_at, \
             readers, editor_groups, data) \
             values ($1, $2, $3, $4, $5, $6::text[], $7::text[], $8)",
            v.id,
            v.view_id,
            v.project_id,
            v.editor_id,
            v.modified_at,
            &v.readers,
            &v.editor_groups,
            v.data,
        )
        .execute(&mut **tx)
        .await
        .step("insert view versions")?;
    }
    for e in &loaded.view_editors {
        sqlx::query!(
            "insert into view_version_editors (version_id, user_id) values ($1, $2)",
            e.version_id,
            e.user_id,
        )
        .execute(&mut **tx)
        .await
        .step("insert view editors")?;
    }
    Ok(())
}

async fn external_views(
    tx: &mut Tx,
    loaded: &mut Loaded,
    report: &mut Report,
) -> Result<(), Error> {
    let rows = sqlx::query!("select id, views_external from legacy.mx_projects order by pid")
        .fetch_all(&mut **tx)
        .await
        .step("read legacy external views")?;
    let projects = project_set(loaded);
    let views: HashSet<&str> = loaded.views.iter().map(|v| v.id.as_str()).collect();
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for r in rows {
        let Some(project_id) = r.id.filter(|p| projects.contains(p)) else {
            continue;
        };
        let (list, bad) = normalise::string_list(r.views_external.as_ref());
        report.issue("project_external_views.invalid", bad);
        let mut position = 0;
        for view_id in list {
            if !views.contains(view_id.as_str()) {
                report.issue("project_external_views.view_dangling", 1);
                continue;
            }
            if !seen.insert((project_id.clone(), view_id.clone())) {
                report.issue("project_external_views.duplicate", 1);
                continue;
            }
            out.push(ExternalViewRow {
                project_id: project_id.clone(),
                view_id,
                position,
            });
            position += 1;
        }
    }
    for e in &out {
        sqlx::query!(
            "insert into project_external_views (project_id, view_id, position) \
             values ($1, $2, $3)",
            e.project_id,
            e.view_id,
            e.position,
        )
        .execute(&mut **tx)
        .await
        .step("insert external views")?;
    }
    loaded.external_views = out;
    Ok(())
}

/// Translations, countries, GEMET and config: copied server-side by typed
/// INSERT ... SELECT; the expected content is read with the same projection.
async fn reference_tables(tx: &mut Tx, loaded: &mut Loaded) -> Result<(), Error> {
    loaded.translations = sqlx::query_as!(
        TranslationRow,
        r#"select t.id as "id!", l.language as "language!", l.value as "value!"
           from legacy.mx_dict_translate t
           cross join lateral (values ('en', t.en), ('fr', t.fr), ('es', t.es),
             ('ru', t.ru), ('zh', t.zh), ('de', t.de), ('bn', t.bn), ('fa', t.fa),
             ('ps', t.ps), ('ar', t.ar)) as l (language, value)
           where t.id is not null and l.value is not null"#
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy translations")?;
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

    loaded.countries = sqlx::query_as!(
        CountryRow,
        r#"select gid as "gid!", iso3code as iso3, adm0_name as name, status, disp_area,
             m49_region_code, m49_subregion_code, m49_intermediate_region_code,
             md5(st_asewkb(geom)) as geom_md5
           from legacy.mx_countries where gid is not null"#
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy countries")?;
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

    loaded.gemet = sqlx::query_as!(
        GemetRow,
        r#"select id as "id!", concept, concept_id, language, label, definition
           from legacy.mx_gemet where id is not null"#
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy gemet")?;
    sqlx::query!(
        "insert into gemet_terms (id, concept, concept_id, language, label, definition) \
         select id, concept, concept_id, language, label, definition \
         from legacy.mx_gemet where id is not null"
    )
    .execute(&mut **tx)
    .await
    .step("insert gemet")?;

    loaded.config = sqlx::query_as!(
        ConfigRow,
        r#"select key as "key!", data as "data!", date_modified as modified_at
           from legacy.mx_config where key is not null and data is not null"#
    )
    .fetch_all(&mut **tx)
    .await
    .step("read legacy config")?;
    sqlx::query!(
        "insert into config (key, data, modified_at) \
         select key, data, date_modified from legacy.mx_config \
         where key is not null and data is not null"
    )
    .execute(&mut **tx)
    .await
    .step("insert config")?;

    let legacy = sqlx::query!(
        r#"select
             (select count(*) from legacy.mx_dict_translate where id is null) as "translations!",
             (select count(*) from legacy.mx_countries where gid is null) as "countries!",
             (select count(*) from legacy.mx_gemet where id is null) as "gemet!",
             (select count(*) from legacy.mx_config where key is null or data is null)
               as "config!""#
    )
    .fetch_one(&mut **tx)
    .await
    .step("count legacy reference rows")?;
    for (name, n) in [
        ("translations", legacy.translations),
        ("countries", legacy.countries),
        ("gemet_terms", legacy.gemet),
        ("config", legacy.config),
    ] {
        if n > 0 {
            *loaded.skipped.entry(name).or_default() += usize::try_from(n).unwrap_or(0);
        }
    }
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

/// Compare the committed target content with the normalised legacy rows.
fn entity<T: Serialize>(
    report: &mut Report,
    loaded: &Loaded,
    name: &'static str,
    expected: &[T],
    actual: &[T],
) {
    let expected_digest = digest(expected);
    let actual_digest = digest(actual);
    report.fingerprint.insert(name.to_owned(), actual_digest);
    report.entities.push(Entity {
        name,
        expected: count(expected.len()),
        imported: count(actual.len()),
        skipped: count(loaded.skipped.get(name).copied().unwrap_or(0)),
        check: Check::compare(expected_digest, actual_digest),
    });
}

fn sorted<T: Clone, K: Ord>(rows: &[T], key: impl Fn(&T) -> K) -> Vec<T> {
    let mut v = rows.to_vec();
    v.sort_by_key(key);
    v
}

/// Read the target back and record counts and checksums per entity.
pub(crate) async fn verify(
    target: &PgPool,
    loaded: &Loaded,
    report: &mut Report,
) -> Result<(), Error> {
    let users = sqlx::query_as!(
        UserRow,
        r#"select id, email::text as "email!", is_validated, validated_at, is_hidden,
             hidden_at, last_visit_at, language, preferences from users"#
    )
    .fetch_all(target)
    .await
    .step("read back users")?;
    entity(
        report,
        loaded,
        "users",
        &sorted(&loaded.users, |r| r.id),
        &sorted(&users, |r| r.id),
    );

    let projects = sqlx::query_as!(
        ProjectRow,
        "select id, legacy_short_id, alias, title, description, is_active, is_public, \
         allow_join, creator_id, created_at, modified_at, map_position, map_projection, \
         map_boundary_type, countries, topics, states_views, theme_ref, logo, org_name, \
         org_contact_name, org_contact_email, terms_of_use, featured_rank, is_legacy \
         from projects"
    )
    .fetch_all(target)
    .await
    .step("read back projects")?;
    let by_id = |r: &ProjectRow| r.id.clone();
    entity(
        report,
        loaded,
        "projects",
        &sorted(&loaded.projects, by_id),
        &sorted(&projects, by_id),
    );

    let members = sqlx::query_as!(
        MemberRow,
        r#"select project_id, user_id, role::text as "role!" from project_members"#
    )
    .fetch_all(target)
    .await
    .step("read back project members")?;
    let id = |r: &MemberRow| r.clone();
    entity(
        report,
        loaded,
        "project_members",
        &sorted(&loaded.members, id),
        &sorted(&members, id),
    );

    let contacts = sqlx::query_as!(
        ContactRow,
        "select project_id, user_id from project_contacts"
    )
    .fetch_all(target)
    .await
    .step("read back project contacts")?;
    let id = |r: &ContactRow| r.clone();
    entity(
        report,
        loaded,
        "project_contacts",
        &sorted(&loaded.contacts, id),
        &sorted(&contacts, id),
    );

    let themes = sqlx::query_as!(
        ThemeRow,
        "select id, project_id, creator_id, last_editor_id, modified_at, label, \
         description, colors, is_dark, has_tree, has_water from themes"
    )
    .fetch_all(target)
    .await
    .step("read back themes")?;
    let by_id = |r: &ThemeRow| r.id.clone();
    entity(
        report,
        loaded,
        "themes",
        &sorted(&loaded.themes, by_id),
        &sorted(&themes, by_id),
    );

    verify_versioned(target, loaded, report).await?;
    verify_reference(target, loaded, report).await
}

async fn verify_versioned(
    target: &PgPool,
    loaded: &Loaded,
    report: &mut Report,
) -> Result<(), Error> {
    let id = |r: &ItemRow| r.clone();
    let sources = sqlx::query_as!(ItemRow, "select id, type as kind from sources")
        .fetch_all(target)
        .await
        .step("read back sources")?;
    entity(
        report,
        loaded,
        "sources",
        &sorted(&loaded.sources, id),
        &sorted(&sources, id),
    );

    let versions = sqlx::query_as!(
        SourceVersionRow,
        r#"select id, source_id, project_id, editor_id, modified_at,
             readers::text[] as "readers!", editor_groups::text[] as "editor_groups!",
             services, is_validated, is_global, data from source_versions"#
    )
    .fetch_all(target)
    .await
    .step("read back source versions")?;
    let by_id = |r: &SourceVersionRow| r.id;
    entity(
        report,
        loaded,
        "source_versions",
        &sorted(&loaded.source_versions, by_id),
        &sorted(&versions, by_id),
    );

    let editors = sqlx::query_as!(
        EditorRow,
        "select version_id, user_id from source_version_editors"
    )
    .fetch_all(target)
    .await
    .step("read back source editors")?;
    let e = |r: &EditorRow| r.clone();
    entity(
        report,
        loaded,
        "source_version_editors",
        &sorted(&loaded.source_editors, e),
        &sorted(&editors, e),
    );
    verify_views(target, loaded, report).await
}

async fn verify_views(target: &PgPool, loaded: &Loaded, report: &mut Report) -> Result<(), Error> {
    let id = |r: &ItemRow| r.clone();
    let e = |r: &EditorRow| r.clone();
    let views = sqlx::query_as!(ItemRow, "select id, type as kind from views")
        .fetch_all(target)
        .await
        .step("read back views")?;
    entity(
        report,
        loaded,
        "views",
        &sorted(&loaded.views, id),
        &sorted(&views, id),
    );

    let versions = sqlx::query_as!(
        ViewVersionRow,
        r#"select id, view_id, project_id, editor_id, modified_at,
             readers::text[] as "readers!", editor_groups::text[] as "editor_groups!",
             data from view_versions"#
    )
    .fetch_all(target)
    .await
    .step("read back view versions")?;
    let by_id = |r: &ViewVersionRow| r.id;
    entity(
        report,
        loaded,
        "view_versions",
        &sorted(&loaded.view_versions, by_id),
        &sorted(&versions, by_id),
    );

    let editors = sqlx::query_as!(
        EditorRow,
        "select version_id, user_id from view_version_editors"
    )
    .fetch_all(target)
    .await
    .step("read back view editors")?;
    entity(
        report,
        loaded,
        "view_version_editors",
        &sorted(&loaded.view_editors, e),
        &sorted(&editors, e),
    );

    let external = sqlx::query_as!(
        ExternalViewRow,
        "select project_id, view_id, position from project_external_views"
    )
    .fetch_all(target)
    .await
    .step("read back external views")?;
    let x = |r: &ExternalViewRow| r.clone();
    entity(
        report,
        loaded,
        "project_external_views",
        &sorted(&loaded.external_views, x),
        &sorted(&external, x),
    );
    Ok(())
}

async fn verify_reference(
    target: &PgPool,
    loaded: &Loaded,
    report: &mut Report,
) -> Result<(), Error> {
    let rows = sqlx::query_as!(
        TranslationRow,
        "select id, language, value from translations"
    )
    .fetch_all(target)
    .await
    .step("read back translations")?;
    let t = |r: &TranslationRow| r.clone();
    entity(
        report,
        loaded,
        "translations",
        &sorted(&loaded.translations, t),
        &sorted(&rows, t),
    );

    let rows = sqlx::query_as!(
        CountryRow,
        "select gid, iso3, name, status, disp_area, m49_region_code, m49_subregion_code, \
         m49_intermediate_region_code, md5(st_asewkb(geom)) as geom_md5 from countries"
    )
    .fetch_all(target)
    .await
    .step("read back countries")?;
    let c = |r: &CountryRow| r.gid;
    entity(
        report,
        loaded,
        "countries",
        &sorted(&loaded.countries, c),
        &sorted(&rows, c),
    );

    let rows = sqlx::query_as!(
        GemetRow,
        "select id, concept, concept_id, language, label, definition from gemet_terms"
    )
    .fetch_all(target)
    .await
    .step("read back gemet")?;
    let g = |r: &GemetRow| r.id;
    entity(
        report,
        loaded,
        "gemet_terms",
        &sorted(&loaded.gemet, g),
        &sorted(&rows, g),
    );

    let rows = sqlx::query_as!(ConfigRow, "select key, data, modified_at from config")
        .fetch_all(target)
        .await
        .step("read back config")?;
    let k = |r: &ConfigRow| r.key.clone();
    entity(
        report,
        loaded,
        "config",
        &sorted(&loaded.config, k),
        &sorted(&rows, k),
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn latest_version_gives_the_type() {
        let versions = vec![
            (1, "a".to_owned(), Some("vt".to_owned())),
            (5, "a".to_owned(), Some("rt".to_owned())),
            (3, "b".to_owned(), Some("zz".to_owned())),
            (4, "c".to_owned(), None),
        ];
        let (items, invalid) = items_from_versions(&versions, &["vt", "rt"]);
        assert_eq!(
            items,
            vec![ItemRow {
                id: "a".into(),
                kind: "rt".into()
            }]
        );
        assert_eq!(invalid.len(), 2);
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
