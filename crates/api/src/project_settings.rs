// SPDX-License-Identifier: GPL-3.0-or-later
//! Project settings (docs/projects.md, "Settings"): information, appearance,
//! map settings and access of one project, read and saved by its admins
//! (root included). The rules follow the legacy project configuration
//! (`tools_project_config.R`, `schema_project_config.R`, `validation.json`):
//! an English title and description (1–150 and 1–5000 characters), titles
//! unique across projects in any language, an alias of 1–30 `[a-z0-9_-]`
//! unique across projects, ISO 19115 topics, and the default project kept
//! public. A save carries the `modifiedAt` it was made from: a newer version
//! answers 409, so two admins never overwrite each other unknowingly.

use std::collections::{BTreeMap, BTreeSet};

use axum::Json;
use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::auth::store::User;
use crate::authz::{self, Role};
use crate::projects::{ProjectsState, internal, personal, unavailable};

/// Interface languages (`web/src/i18n/languages.ts`).
pub const LANGUAGES: [&str; 10] = ["en", "fr", "es", "ru", "zh", "ar", "de", "bn", "fa", "ps"];

/// Built-in map themes (`web/src/mapx-style/themes/`); others live in `themes`.
pub const BUILT_IN_THEMES: [&str; 8] = [
    "classic_light",
    "classic_dark",
    "color_light",
    "color_dark",
    "tree_light",
    "tree_dark",
    "water_light",
    "water_dark",
];

/// ISO 19115 topic categories, as the legacy project themes.
pub const TOPICS: [&str; 19] = [
    "biota",
    "boundaries",
    "farming",
    "climatologyMeteorologyAtmosphere",
    "economy",
    "elevation",
    "environment",
    "geoscientificInformation",
    "health",
    "imageryBaseMapsEarthCover",
    "intelligenceMilitary",
    "inlandWaters",
    "location",
    "oceans",
    "planningCadastre",
    "society",
    "structure",
    "transportation",
    "utilitiesCommunication",
];

const TITLE_MAX: usize = 150;
const DESCRIPTION_MAX: usize = 5000;
const ALIAS_MAX: usize = 30;
const TEXT_MAX: usize = 300;
const TERMS_MAX: usize = 5000;
const EMAIL_MAX: usize = 254;

/// The initial map view of a project (legacy `map_position`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapPosition {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub z: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lat: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lng: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pitch: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bearing: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub n: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub s: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub e: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub w: Option<f64>,
    #[serde(default)]
    pub fit_to_bounds: bool,
    #[serde(default)]
    pub use_max_bounds: bool,
}

/// The map projection (legacy `map_projection`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapProjection {
    pub name: String,
    #[serde(default)]
    pub disable_globe: bool,
}

/// Settings as saved by an admin.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsInput {
    #[serde(default)]
    pub title: BTreeMap<String, String>,
    #[serde(default)]
    pub description: BTreeMap<String, String>,
    #[serde(default)]
    pub topics: Vec<String>,
    pub alias: Option<String>,
    pub org_name: Option<String>,
    pub org_contact_name: Option<String>,
    pub org_contact_email: Option<String>,
    pub terms_of_use: Option<String>,
    pub theme: Option<String>,
    #[serde(default)]
    pub countries: Vec<String>,
    pub map_position: Option<MapPosition>,
    pub map_projection: Option<MapProjection>,
    pub map_boundary_type: String,
    pub is_public: bool,
    pub allow_join: bool,
    /// The version the edit started from (null: never saved).
    pub modified_at: Option<String>,
    /// The editor's interface language: its title and description are
    /// required too, as in legacy (English always).
    pub language: Option<String>,
}

/// Settings as read: the saved fields plus the id.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub id: String,
    pub title: Value,
    pub description: Value,
    pub topics: Vec<String>,
    pub alias: Option<String>,
    pub org_name: Option<String>,
    pub org_contact_name: Option<String>,
    pub org_contact_email: Option<String>,
    pub terms_of_use: Option<String>,
    pub theme: Option<String>,
    pub countries: Vec<String>,
    pub map_position: Option<Value>,
    pub map_projection: Option<Value>,
    pub map_boundary_type: String,
    pub is_public: bool,
    pub allow_join: bool,
    /// ISO 8601; the version token of the next save.
    pub modified_at: Option<String>,
}

/// Field path (`title.en`, `mapPosition.z`) to error code.
pub type FieldErrors = BTreeMap<String, &'static str>;

/// A trimmed optional text: blank is none.
fn text(v: Option<&String>) -> Option<String> {
    v.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty())
}

/// Trimmed i18n texts without blank entries; unknown languages and lengths
/// reported under `field.<lang>`.
fn i18n(
    field: &str,
    texts: &BTreeMap<String, String>,
    max: usize,
    required: &[&str],
    errors: &mut FieldErrors,
) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    for (lang, value) in texts {
        let value = value.trim();
        if value.is_empty() {
            continue;
        }
        if !LANGUAGES.contains(&lang.as_str()) {
            errors.insert(format!("{field}.{lang}"), "unknown_language");
        } else if value.chars().count() > max {
            errors.insert(format!("{field}.{lang}"), "too_long");
        }
        out.insert(lang.clone(), value.to_owned());
    }
    for lang in required {
        if !out.contains_key(*lang) {
            errors.insert(format!("{field}.{lang}"), "required");
        }
    }
    out
}

/// `name@domain.tld`, without spaces.
fn email_shape(email: &str) -> bool {
    let parts: Vec<&str> = email.split('@').collect();
    email.len() <= EMAIL_MAX
        && parts.len() == 2
        && !parts[0].is_empty()
        && parts[1].contains('.')
        && !email.chars().any(char::is_whitespace)
}

fn within(v: Option<f64>, min: f64, max: f64) -> bool {
    v.is_none_or(|x| x.is_finite() && (min..=max).contains(&x))
}

fn position_errors(p: &MapPosition, errors: &mut FieldErrors) {
    let checks = [
        ("z", p.z, 0.0, 22.0),
        ("lat", p.lat, -90.0, 90.0),
        ("lng", p.lng, -180.0, 180.0),
        ("pitch", p.pitch, 0.0, 85.0),
        ("bearing", p.bearing, -360.0, 360.0),
        ("n", p.n, -90.0, 90.0),
        ("s", p.s, -90.0, 90.0),
        ("e", p.e, -360.0, 360.0),
        ("w", p.w, -360.0, 360.0),
    ];
    for (key, value, min, max) in checks {
        if !within(value, min, max) {
            errors.insert(format!("mapPosition.{key}"), "invalid");
        }
    }
    // Fitting or limiting the map needs the whole extent.
    if p.fit_to_bounds || p.use_max_bounds {
        for (key, value) in [("n", p.n), ("s", p.s), ("e", p.e), ("w", p.w)] {
            if value.is_none() {
                errors.insert(format!("mapPosition.{key}"), "required");
            }
        }
    }
}

/// Clean settings, ready to store.
#[derive(Debug)]
pub struct Clean {
    title: BTreeMap<String, String>,
    description: BTreeMap<String, String>,
    topics: Vec<String>,
    alias: Option<String>,
    org_name: Option<String>,
    org_contact_name: Option<String>,
    org_contact_email: Option<String>,
    terms_of_use: Option<String>,
    theme: Option<String>,
    countries: Vec<String>,
    map_position: Option<MapPosition>,
    map_projection: Option<MapProjection>,
    map_boundary_type: String,
    is_public: bool,
    allow_join: bool,
}

/// The checks that need no database.
///
/// # Errors
/// The field errors, when any.
pub fn check(input: &SettingsInput, is_default: bool) -> Result<Clean, FieldErrors> {
    let mut errors = FieldErrors::new();
    let mut required = vec!["en"];
    if let Some(lang) = input.language.as_deref()
        && lang != "en"
        && LANGUAGES.contains(&lang)
    {
        required.push(lang);
    }
    let title = i18n("title", &input.title, TITLE_MAX, &required, &mut errors);
    let description = i18n(
        "description",
        &input.description,
        DESCRIPTION_MAX,
        &required,
        &mut errors,
    );
    let topics: BTreeSet<&str> = input.topics.iter().map(String::as_str).collect();
    if !topics.iter().all(|t| TOPICS.contains(t)) {
        errors.insert("topics".into(), "invalid");
    }
    let alias = text(input.alias.as_ref());
    if let Some(a) = &alias
        && (a.len() > ALIAS_MAX
            || !a
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-'))
    {
        errors.insert("alias".into(), "invalid");
    }
    let org_name = text(input.org_name.as_ref());
    let org_contact_name = text(input.org_contact_name.as_ref());
    let org_contact_email = text(input.org_contact_email.as_ref());
    let terms_of_use = text(input.terms_of_use.as_ref());
    for (field, value, max) in [
        ("orgName", &org_name, TEXT_MAX),
        ("orgContactName", &org_contact_name, TEXT_MAX),
        ("termsOfUse", &terms_of_use, TERMS_MAX),
    ] {
        if value.as_ref().is_some_and(|v| v.chars().count() > max) {
            errors.insert(field.into(), "too_long");
        }
    }
    if org_contact_email
        .as_deref()
        .is_some_and(|e| !email_shape(e))
    {
        errors.insert("orgContactEmail".into(), "invalid");
    }
    let theme = text(input.theme.as_ref());
    let countries: Vec<String> = input
        .countries
        .iter()
        .map(|c| c.trim().to_owned())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    if !countries
        .iter()
        .all(|c| c.len() == 3 && c.bytes().all(|b| b.is_ascii_uppercase()))
    {
        errors.insert("countries".into(), "invalid");
    }
    if let Some(p) = &input.map_position {
        position_errors(p, &mut errors);
    }
    if let Some(p) = &input.map_projection
        && !["mercator", "globe"].contains(&p.name.as_str())
    {
        errors.insert("mapProjection.name".into(), "invalid");
    }
    if !["un", "wmo", "osm", "none"].contains(&input.map_boundary_type.as_str()) {
        errors.insert("mapBoundaryType".into(), "invalid");
    }
    if is_default && !input.is_public {
        errors.insert("isPublic".into(), "default_must_be_public");
    }
    if !errors.is_empty() {
        return Err(errors);
    }
    Ok(Clean {
        title,
        description,
        topics: topics.into_iter().map(str::to_owned).collect(),
        alias,
        org_name,
        org_contact_name,
        org_contact_email,
        terms_of_use,
        theme,
        countries,
        map_position: input.map_position.clone(),
        map_projection: input.map_projection.clone(),
        map_boundary_type: input.map_boundary_type.clone(),
        is_public: input.is_public,
        allow_join: input.allow_join,
    })
}

/// The checks against other rows: titles and alias taken, theme known.
/// Countries are only checked for their shape: the legacy list (ISO 3166
/// alpha-3 names of the dictionary) and the boundaries table differ by a few
/// codes, and an unknown code highlights nothing.
async fn check_db(
    db: &mut sqlx::PgConnection,
    id: &str,
    clean: &Clean,
) -> sqlx::Result<FieldErrors> {
    let mut errors = FieldErrors::new();
    let langs: Vec<String> = clean.title.keys().cloned().collect();
    let lowered: Vec<String> = clean.title.values().map(|t| t.to_lowercase()).collect();
    let taken = sqlx::query_scalar!(
        r#"select distinct mine.lang as "lang!"
           from unnest($2::text[], $3::text[]) as mine (lang, title)
           where exists (
               select 1 from projects p, jsonb_each_text(p.title) t
               where p.id <> $1 and lower(t.value) = mine.title)"#,
        id,
        &langs,
        &lowered,
    )
    .fetch_all(&mut *db)
    .await?;
    for lang in taken {
        errors.insert(format!("title.{lang}"), "taken");
    }
    if let Some(alias) = &clean.alias {
        let used = sqlx::query_scalar!(
            r#"select exists (select 1 from projects where id <> $1 and alias = $2) as "used!""#,
            id,
            alias
        )
        .fetch_one(&mut *db)
        .await?;
        if used {
            errors.insert("alias".into(), "taken");
        }
    }
    if let Some(theme) = &clean.theme
        && !BUILT_IN_THEMES.contains(&theme.as_str())
    {
        let known = sqlx::query_scalar!(
            r#"select exists (select 1 from themes where id = $1) as "known!""#,
            theme
        )
        .fetch_one(&mut *db)
        .await?;
        if !known {
            errors.insert("theme".into(), "invalid");
        }
    }
    Ok(errors)
}

async fn read(db: &mut sqlx::PgConnection, id: &str) -> sqlx::Result<Option<Settings>> {
    let row = sqlx::query!(
        r#"select id, title, description, topics, alias, org_name, org_contact_name,
                  org_contact_email, terms_of_use, theme_ref, countries, map_position,
                  map_projection, map_boundary_type, is_public, allow_join,
                  to_json(modified_at) #>> '{}' as modified_at
           from projects where id = $1"#,
        id
    )
    .fetch_optional(&mut *db)
    .await?;
    Ok(row.map(|r| Settings {
        id: r.id,
        title: r.title,
        description: r.description,
        topics: r.topics,
        alias: r.alias,
        org_name: r.org_name,
        org_contact_name: r.org_contact_name,
        org_contact_email: r.org_contact_email,
        terms_of_use: r.terms_of_use,
        theme: r.theme_ref,
        countries: r.countries,
        map_position: r.map_position,
        map_projection: r.map_projection,
        map_boundary_type: r.map_boundary_type,
        is_public: r.is_public,
        allow_join: r.allow_join,
        modified_at: r.modified_at,
    }))
}

/// Stores `clean` when the project is still at `version`; false otherwise.
async fn write(
    db: &mut sqlx::PgConnection,
    id: &str,
    version: Option<&str>,
    clean: &Clean,
) -> sqlx::Result<bool> {
    let done = sqlx::query!(
        r#"update projects set
               title = $3, description = $4, topics = $5, alias = $6, org_name = $7,
               org_contact_name = $8, org_contact_email = $9, terms_of_use = $10,
               theme_ref = $11, countries = $12, map_position = $13, map_projection = $14,
               map_boundary_type = $15, is_public = $16, allow_join = $17,
               modified_at = greatest(now(), modified_at + interval '1 microsecond')
           where id = $1 and (to_json(modified_at) #>> '{}') is not distinct from $2"#,
        id,
        version,
        to_json(&clean.title),
        to_json(&clean.description),
        &clean.topics,
        clean.alias,
        clean.org_name,
        clean.org_contact_name,
        clean.org_contact_email,
        clean.terms_of_use,
        clean.theme,
        &clean.countries,
        clean.map_position.as_ref().map(to_json),
        clean.map_projection.as_ref().map(to_json),
        clean.map_boundary_type,
        clean.is_public,
        clean.allow_join,
    )
    .execute(&mut *db)
    .await?;
    Ok(done.rows_affected() == 1)
}

fn to_json<T: Serialize>(v: &T) -> Value {
    serde_json::to_value(v).unwrap_or(Value::Null)
}

/// The caller, when an admin (or root) of the visible project `id`.
async fn admin(auth: &crate::auth::Auth, headers: &HeaderMap, id: &str) -> Result<User, Response> {
    let user = auth.user(headers).await.map_err(|e| internal(&e))?;
    let role = authz::project_role(auth.db(), user.as_ref(), id)
        .await
        .map_err(|e| internal(&e))?;
    authz::require(user.as_ref(), role, Role::Admin).map_err(|r| personal(r.into_response()))?;
    user.ok_or_else(|| personal(authz::Refusal::SignInRequired.into_response()))
}

/// `GET /projects/{id}/settings`: admins only.
pub(crate) async fn get(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    if let Err(res) = admin(auth, &headers, &id).await {
        return res;
    }
    let mut conn = match auth.db().acquire().await {
        Ok(c) => c,
        Err(e) => return internal(&e),
    };
    match read(&mut conn, &id).await {
        Ok(Some(s)) => personal(Json(s).into_response()),
        Ok(None) => personal(authz::Refusal::NotFound.into_response()),
        Err(e) => internal(&e),
    }
}

/// `PUT /projects/{id}/settings`: admins only; 422 with field errors, 409
/// when the project changed since `modifiedAt`.
pub(crate) async fn put(
    State(state): State<ProjectsState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Result<Json<SettingsInput>, JsonRejection>,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    if let Err(res) = admin(auth, &headers, &id).await {
        return res;
    }
    let Ok(Json(input)) = body else {
        return personal(
            (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "bad_request" })),
            )
                .into_response(),
        );
    };
    let invalid = |fields: &FieldErrors| {
        personal(
            (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(json!({ "error": "invalid", "fields": fields })),
            )
                .into_response(),
        )
    };
    let is_default = state.default_project() == Some(id.as_str());
    let clean = match check(&input, is_default) {
        Ok(c) => c,
        Err(fields) => return invalid(&fields),
    };
    match save(auth.db(), &id, input.modified_at.as_deref(), &clean).await {
        Ok(Saved::Done(settings)) => personal(Json(settings).into_response()),
        Ok(Saved::Invalid(fields)) => invalid(&fields),
        Ok(Saved::Conflict) => {
            personal((StatusCode::CONFLICT, Json(json!({ "error": "conflict" }))).into_response())
        }
        Ok(Saved::Missing) => personal(authz::Refusal::NotFound.into_response()),
        Err(e) => internal(&e),
    }
}

enum Saved {
    Done(Box<Settings>),
    Invalid(FieldErrors),
    Conflict,
    Missing,
}

/// Checks against the other projects, writes and reads back in one
/// transaction. Saves take a common lock first, so two projects never take
/// the same title or alias at once, and the answer is the version written.
async fn save(db: &PgPool, id: &str, version: Option<&str>, clean: &Clean) -> sqlx::Result<Saved> {
    let mut tx = db.begin().await?;
    sqlx::query!("select pg_advisory_xact_lock(hashtext('mapx.project_settings'))")
        .execute(&mut *tx)
        .await?;
    let fields = check_db(&mut tx, id, clean).await?;
    // Refusals end the transaction first: the settings lock never outlives the answer.
    if !fields.is_empty() {
        tx.rollback().await?;
        return Ok(Saved::Invalid(fields));
    }
    if !write(&mut tx, id, version, clean).await? {
        tx.rollback().await?;
        return Ok(Saved::Conflict);
    }
    let saved = read(&mut tx, id).await?;
    tx.commit().await?;
    Ok(saved.map_or(Saved::Missing, |s| Saved::Done(Box::new(s))))
}

#[cfg(test)]
mod tests {
    use super::BUILT_IN_THEMES;

    #[test]
    fn built_in_themes_match_the_web_theme_files() {
        let dir = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../web/src/mapx-style/themes"
        );
        let mut files: Vec<String> = std::fs::read_dir(dir)
            .expect("themes dir")
            .filter_map(|e| {
                let name = e.ok()?.file_name().into_string().ok()?;
                name.strip_suffix(".json").map(str::to_owned)
            })
            .collect();
        files.sort();
        let mut ids: Vec<&str> = BUILT_IN_THEMES.to_vec();
        ids.sort_unstable();
        assert_eq!(files, ids);
    }
}
