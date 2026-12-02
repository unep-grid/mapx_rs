// SPDX-License-Identifier: GPL-3.0-or-later
//! Uploads (docs/uploads.md): a resumable upload of one file into a project,
//! then its import as a source and a view. Publishers only, and only their
//! own uploads; the same routes serve the app and scripted imports.

mod gdal;
mod hosted;
pub(crate) mod ids;
mod job;
mod raster;
mod store;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::rejection::JsonRejection;
use axum::extract::{Path as UrlPath, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use tokio::sync::Semaphore;

use crate::auth::Auth;
use crate::auth::store::User;
use crate::authz::{self, Role};
use crate::project_settings::LANGUAGES;
use crate::projects::{internal, personal, unavailable};

/// Largest chunk of one `PATCH`.
pub const CHUNK_MAX: u64 = 16 * 1024 * 1024;
/// Largest file by default (legacy `upload_size_max`).
pub const DEFAULT_MAX_BYTES: u64 = 200 * 1024 * 1024;
/// GDAL time limit by default.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(30 * 60);
/// Features of one upload by default.
pub const DEFAULT_MAX_FEATURES: u64 = 5_000_000;
/// Database bytes of one converted upload by default (staged table, indexes included).
pub const DEFAULT_MAX_TABLE_BYTES: i64 = 5 * 1024 * 1024 * 1024;
/// Active uploads per user by default.
pub const DEFAULT_ACTIVE_PER_USER: i64 = 10;
/// Bytes of all active uploads by default (the upload volume).
pub const DEFAULT_DISK_BYTES: i64 = 20 * 1024 * 1024 * 1024;
/// Largest hosted file (`PMTiles`, COG) by default: they go to the object store, not the database.
pub const DEFAULT_MAX_HOSTED_BYTES: u64 = 10 * 1024 * 1024 * 1024;
/// Imports at once.
const IMPORTS_AT_ONCE: usize = 2;
/// Time to send one chunk (within its ten-minute lease).
const CHUNK_DEADLINE: Duration = Duration::from_secs(9 * 60);

/// The upload service: where files go, the database for GDAL, the limits.
#[derive(Debug, Clone)]
pub struct Uploads {
    dir: Arc<PathBuf>,
    target: gdal::Target,
    max_bytes: u64,
    max_features: u64,
    max_table_bytes: i64,
    quotas: store::Quotas,
    timeout: Duration,
    imports: Arc<Semaphore>,
    /// Where hosted files go; None: they are refused (`unsupported_format`).
    objects: Option<crate::hosted::Objects>,
    max_hosted_bytes: u64,
}

impl Uploads {
    /// Files under `dir`; GDAL writes to `database_url` (the API's database).
    ///
    /// # Errors
    /// Not a PostgreSQL URL.
    pub fn new(dir: impl Into<PathBuf>, database_url: &str) -> Result<Self, String> {
        Ok(Self {
            dir: Arc::new(dir.into()),
            target: gdal::Target::from_url(database_url)?,
            max_bytes: DEFAULT_MAX_BYTES,
            max_features: DEFAULT_MAX_FEATURES,
            max_table_bytes: DEFAULT_MAX_TABLE_BYTES,
            quotas: store::Quotas {
                per_user: DEFAULT_ACTIVE_PER_USER,
                total_bytes: DEFAULT_DISK_BYTES,
            },
            timeout: DEFAULT_TIMEOUT,
            imports: Arc::new(Semaphore::new(IMPORTS_AT_ONCE)),
            objects: None,
            max_hosted_bytes: DEFAULT_MAX_HOSTED_BYTES,
        })
    }

    /// Features of one upload at most.
    #[must_use]
    pub fn with_max_features(mut self, max: u64) -> Self {
        self.max_features = max;
        self
    }

    /// Database bytes of one converted upload at most (GDAL is stopped past it).
    #[must_use]
    pub fn with_max_table_bytes(mut self, max: i64) -> Self {
        self.max_table_bytes = max;
        self
    }

    /// Active uploads per user, and bytes of all active uploads together.
    #[must_use]
    pub fn with_quotas(mut self, per_user: i64, total_bytes: i64) -> Self {
        self.quotas = store::Quotas {
            per_user,
            total_bytes,
        };
        self
    }

    /// Largest file accepted.
    #[must_use]
    pub fn with_max_bytes(mut self, max: u64) -> Self {
        self.max_bytes = max;
        self
    }

    /// Hosted files (`PMTiles`) accepted, kept in `objects`, at most `max_bytes` each.
    #[must_use]
    pub fn with_objects(mut self, objects: crate::hosted::Objects, max_bytes: u64) -> Self {
        self.objects = Some(objects);
        self.max_hosted_bytes = max_bytes;
        self
    }

    /// The extension of a file this service takes: a GDAL format, or a hosted one when a store is set.
    fn extension(&self, filename: &str) -> Option<String> {
        gdal::extension(filename)
            .or_else(|| hosted::extension(filename).filter(|_| self.objects.is_some()))
    }

    /// Largest file for this name: hosted files have their own limit.
    fn max_bytes_of(&self, filename: &str) -> u64 {
        if hosted::extension(filename).is_some() {
            self.max_hosted_bytes
        } else {
            self.max_bytes
        }
    }

    /// GDAL time limit.
    #[must_use]
    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    /// Before serving: imports cut by a restart end as interrupted and their
    /// staged tables are dropped. One API instance runs imports: another one
    /// would take this one's imports for interrupted.
    ///
    /// # Errors
    /// A database error (the API should not start).
    pub async fn recover(&self, db: &sqlx::PgPool) -> sqlx::Result<()> {
        job::recover(db).await
    }

    /// Sweeps every hour (idle imports, old uploads, unneeded files).
    pub fn spawn_sweeper(&self, db: sqlx::PgPool) {
        let uploads = self.clone();
        tokio::spawn(async move {
            loop {
                if let Err(e) = job::sweep(&db, &uploads).await {
                    tracing::error!(error = %e, "upload: sweep");
                }
                tokio::time::sleep(Duration::from_secs(3600)).await;
            }
        });
    }

    fn file_path(&self, id: &str, filename: &str) -> PathBuf {
        // Whatever the store: a file keeps its path across a restart without one.
        let ext = gdal::extension(filename)
            .or_else(|| hosted::extension(filename))
            .unwrap_or_default();
        self.dir.join(format!("{id}.{ext}"))
    }

    async fn remove_file(&self, id: &str, filename: &str) {
        let path = self.file_path(id, filename);
        if let Err(e) = tokio::fs::remove_file(&path).await
            && e.kind() != std::io::ErrorKind::NotFound
        {
            tracing::error!(error = %e, "upload: remove file");
        }
    }

    /// Files of the upload directory not modified for `age`, with their upload id.
    async fn files_older_than(&self, age: Duration) -> Vec<(String, PathBuf)> {
        let mut out = Vec::new();
        let Ok(mut entries) = tokio::fs::read_dir(self.dir.as_path()).await else {
            return out;
        };
        while let Ok(Some(entry)) = entries.next_entry().await {
            let old = entry
                .metadata()
                .await
                .ok()
                .filter(std::fs::Metadata::is_file)
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.elapsed().ok())
                .is_some_and(|e| e > age);
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            if old {
                let id = name.split_once('.').map_or(name, |(id, _)| id);
                out.push((id.to_owned(), entry.path()));
            }
        }
        out
    }
}

#[derive(Debug, Clone)]
struct UploadState {
    auth: Option<Auth>,
    uploads: Option<Uploads>,
}

/// Routes under `/projects/{p}/uploads`; 503 without auth or uploads.
pub fn routes(auth: Option<Auth>, uploads: Option<Uploads>) -> Router {
    Router::new()
        .route("/projects/{p}/uploads", get(list).post(create))
        .route("/epsg", get(epsg))
        .route(
            "/projects/{p}/uploads/{u}",
            get(one).patch(append).delete(cancel),
        )
        .with_state(UploadState { auth, uploads })
}

fn error(status: StatusCode, code: &str) -> Response {
    personal((status, Json(json!({ "error": code }))).into_response())
}

fn with_upload(status: StatusCode, code: &str, upload: &store::Upload) -> Response {
    personal((status, Json(json!({ "error": code, "upload": upload }))).into_response())
}

/// The services and the signed-in publisher (or admin) of `project`.
async fn guard(
    state: &UploadState,
    headers: &HeaderMap,
    project: &str,
) -> Result<(Auth, Uploads, User), Response> {
    let (Some(auth), Some(uploads)) = (state.auth.clone(), state.uploads.clone()) else {
        return Err(unavailable());
    };
    let user = auth.user(headers).await.map_err(|e| internal(&e))?;
    let role = authz::project_role(auth.db(), user.as_ref(), project)
        .await
        .map_err(|e| internal(&e))?;
    authz::require(user.as_ref(), role, Role::Publisher)
        .map_err(|r| personal(r.into_response()))?;
    let user = user.ok_or_else(|| personal(authz::Refusal::SignInRequired.into_response()))?;
    Ok((auth, uploads, user))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateInput {
    filename: String,
    size: i64,
    title: Option<String>,
    language: Option<String>,
    source_srs: Option<i64>,
    enable_download: Option<bool>,
    enable_wms: Option<bool>,
    /// A view with the source (default true; vector sources only).
    create_view: Option<bool>,
    /// The view's attribute, by its name in the file; else the server picks one.
    attribute: Option<String>,
}

/// Field errors, or the options to store.
fn check(
    input: &CreateInput,
    readable: impl Fn(&str) -> bool,
) -> Result<Value, BTreeMap<&'static str, &'static str>> {
    let mut fields = BTreeMap::new();
    let name = input.filename.trim();
    if name.is_empty() || name.len() > 255 || name.contains(['/', '\\', '\0']) {
        fields.insert("filename", "invalid");
    } else if !readable(name) {
        fields.insert("filename", "unsupported_format");
    }
    if input.size <= 0 {
        fields.insert("size", "invalid");
    }
    let title = input.title.as_deref().map(str::trim);
    if title.is_some_and(|t| t.is_empty() || t.chars().count() > 255) {
        fields.insert("title", "invalid");
    }
    let language = input.language.as_deref().unwrap_or("en");
    if !LANGUAGES.contains(&language) {
        fields.insert("language", "invalid");
    }
    if input
        .source_srs
        .is_some_and(|s| !(1..=999_999).contains(&s))
    {
        fields.insert("sourceSrs", "invalid");
    }
    let attribute = input
        .attribute
        .as_deref()
        .map(str::trim)
        .filter(|a| !a.is_empty());
    if attribute.is_some_and(|a| a.chars().count() > 255 || a.contains('\0')) {
        fields.insert("attribute", "invalid");
    }
    if !fields.is_empty() {
        return Err(fields);
    }
    let mut options = json!({
        "language": language,
        "enableDownload": input.enable_download.unwrap_or(false),
        "enableWms": input.enable_wms.unwrap_or(false),
        "createView": input.create_view.unwrap_or(true),
    });
    if let Some(a) = attribute {
        options["attribute"] = json!(a);
    }
    if let Some(t) = title {
        options["title"] = json!(t);
    }
    if let Some(s) = input.source_srs {
        options["sourceSrs"] = json!(s);
    }
    Ok(options)
}

/// `POST /projects/{p}/uploads`: 201 and the upload, receiving.
async fn create(
    State(state): State<UploadState>,
    UrlPath(project): UrlPath<String>,
    headers: HeaderMap,
    body: Result<Json<CreateInput>, JsonRejection>,
) -> Response {
    let (auth, uploads, user) = match guard(&state, &headers, &project).await {
        Ok(g) => g,
        Err(res) => return res,
    };
    let Ok(Json(input)) = body else {
        return error(StatusCode::BAD_REQUEST, "bad_request");
    };
    let options = match check(&input, |name| uploads.extension(name).is_some()) {
        Ok(o) => o,
        Err(fields) => {
            return personal(
                (
                    StatusCode::UNPROCESSABLE_ENTITY,
                    Json(json!({ "error": "invalid", "fields": fields })),
                )
                    .into_response(),
            );
        }
    };
    let max = uploads.max_bytes_of(input.filename.trim());
    if u64::try_from(input.size).unwrap_or(u64::MAX) > max {
        return personal(
            (
                StatusCode::PAYLOAD_TOO_LARGE,
                Json(json!({ "error": "too_large", "max": max })),
            )
                .into_response(),
        );
    }
    let Ok(id) = ids::upload_id() else {
        return internal(&"no randomness");
    };
    let filename = input.filename.trim();
    if let Err(e) = tokio::fs::File::create(uploads.file_path(&id, filename)).await {
        return internal(&e);
    }
    let new = store::New {
        id: &id,
        project: &project,
        user: user.id,
        filename,
        size: input.size,
        options: &options,
    };
    let created = store::create(auth.db(), &new, uploads.quotas).await;
    if !matches!(created, Ok(store::Created::Done(_))) {
        uploads.remove_file(&id, filename).await;
    }
    match created {
        Ok(store::Created::Done(u)) => personal((StatusCode::CREATED, Json(u)).into_response()),
        Ok(store::Created::TooMany) => error(StatusCode::TOO_MANY_REQUESTS, "too_many_uploads"),
        Ok(store::Created::Full) => error(StatusCode::INSUFFICIENT_STORAGE, "storage_full"),
        Err(e) => internal(&e),
    }
}

#[derive(Debug, Deserialize)]
struct EpsgQuery {
    q: Option<String>,
}

/// `GET /epsg?q=`: EPSG coordinate systems of PostGIS (`spatial_ref_sys`) by
/// code or name, 20 at most (the upload manager's picker); public, cached.
async fn epsg(
    State(state): State<UploadState>,
    axum::extract::Query(query): axum::extract::Query<EpsgQuery>,
) -> Response {
    let Some(auth) = state.auth.as_ref() else {
        return unavailable();
    };
    let q: String = query
        .q
        .unwrap_or_default()
        .trim()
        .chars()
        .take(100)
        .collect();
    let rows = sqlx::query!(
        r#"select srid as "srid!", name as "name!" from (
               select srid, substring(srtext from '^[A-Z_]+\["([^"]*)"') as name
               from spatial_ref_sys where auth_name = 'EPSG') s
           where name is not null
             and ($1 = '' or srid::text = $1 or strpos(lower(name), lower($1)) > 0)
           order by srid::text = $1 desc, srid = 4326 desc, srid
           limit 20"#,
        q
    )
    .fetch_all(auth.db())
    .await;
    match rows {
        Ok(rows) => {
            let codes: Vec<Value> = rows
                .iter()
                .map(|r| json!({ "srid": r.srid, "name": r.name }))
                .collect();
            (
                [(axum::http::header::CACHE_CONTROL, "public, max-age=86400")],
                Json(json!({ "codes": codes })),
            )
                .into_response()
        }
        Err(e) => internal(&e),
    }
}

/// `GET /projects/{p}/uploads/{u}`.
async fn one(
    State(state): State<UploadState>,
    UrlPath((project, id)): UrlPath<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let (auth, _, user) = match guard(&state, &headers, &project).await {
        Ok(g) => g,
        Err(res) => return res,
    };
    match store::one(auth.db(), &id, &project, user.id).await {
        Ok(Some(u)) => personal(Json(u).into_response()),
        Ok(None) => error(StatusCode::NOT_FOUND, "not_found"),
        Err(e) => internal(&e),
    }
}

/// `GET /projects/{p}/uploads`.
async fn list(
    State(state): State<UploadState>,
    UrlPath(project): UrlPath<String>,
    headers: HeaderMap,
) -> Response {
    let (auth, _, user) = match guard(&state, &headers, &project).await {
        Ok(g) => g,
        Err(res) => return res,
    };
    match store::list(auth.db(), &project, user.id).await {
        // Whose they are: a page signed in as someone else in another tab drops them.
        Ok(u) => personal(Json(json!({ "uploads": u, "userId": user.id })).into_response()),
        Err(e) => internal(&e),
    }
}

/// `DELETE /projects/{p}/uploads/{u}`: 204; 409 while importing.
async fn cancel(
    State(state): State<UploadState>,
    UrlPath((project, id)): UrlPath<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let (auth, uploads, user) = match guard(&state, &headers, &project).await {
        Ok(g) => g,
        Err(res) => return res,
    };
    let filename = match store::one(auth.db(), &id, &project, user.id).await {
        Ok(Some(u)) => u.filename,
        Ok(None) => return error(StatusCode::NOT_FOUND, "not_found"),
        Err(e) => return internal(&e),
    };
    match store::cancel(auth.db(), &id, &project, user.id).await {
        Ok(Some(before)) if before == "importing" || before == "busy" => {
            error(StatusCode::CONFLICT, "busy")
        }
        Ok(Some(_)) => {
            uploads.remove_file(&id, &filename).await;
            personal(StatusCode::NO_CONTENT.into_response())
        }
        Ok(None) => error(StatusCode::NOT_FOUND, "not_found"),
        Err(e) => internal(&e),
    }
}

enum Written {
    /// Bytes written from the offset.
    Done(u64),
    /// More than the upload or a chunk allows.
    TooLarge,
    /// The client stopped sending.
    Broken,
}

/// Writes `body` at `offset` of `path`; on any refusal the file is cut back to `offset`.
async fn write_at(path: &Path, offset: u64, room: u64, body: Body) -> std::io::Result<Written> {
    let mut file = tokio::fs::OpenOptions::new().write(true).open(path).await?;
    // Anything past the offset is from a broken chunk: cut it.
    file.set_len(offset).await?;
    file.seek(std::io::SeekFrom::Start(offset)).await?;
    let limit = room.min(CHUNK_MAX);
    let mut written: u64 = 0;
    let mut stream = body.into_data_stream();
    let mut outcome = None;
    let deadline = tokio::time::Instant::now() + CHUNK_DEADLINE;
    loop {
        let Ok(next) = tokio::time::timeout_at(deadline, stream.next()).await else {
            outcome = Some(Written::Broken);
            break;
        };
        let Some(chunk) = next else { break };
        let Ok(bytes) = chunk else {
            outcome = Some(Written::Broken);
            break;
        };
        written += bytes.len() as u64;
        if written > limit {
            outcome = Some(Written::TooLarge);
            break;
        }
        file.write_all(&bytes).await?;
    }
    if let Some(refused) = outcome {
        file.set_len(offset).await?;
        return Ok(refused);
    }
    file.flush().await?;
    file.sync_data().await?;
    Ok(Written::Done(written))
}

/// One chunk written under the lease of `token`.
struct Chunk<'a> {
    db: &'a sqlx::PgPool,
    uploads: &'a Uploads,
    id: &'a str,
    token: &'a str,
    offset: i64,
}

impl Chunk<'_> {
    /// Writes `body` and moves the offset; the new offset and the size, or the refusal.
    async fn write(&self, body: Body) -> Result<(i64, i64), Response> {
        let upload = match store::by_id(self.db, self.id).await {
            Ok(Some(u)) => u,
            Ok(None) => return Err(error(StatusCode::NOT_FOUND, "not_found")),
            Err(e) => return Err(internal(&e)),
        };
        let path = self.uploads.file_path(self.id, &upload.filename);
        // Both are non-negative (checked, and by the table).
        let (start, size) = (self.offset.unsigned_abs(), upload.size.unsigned_abs());
        // Within the lease (ten minutes), file work included.
        let written = tokio::time::timeout(
            CHUNK_DEADLINE + Duration::from_secs(30),
            write_at(&path, start, size - start, body),
        )
        .await;
        let written = match written {
            Ok(Ok(Written::Done(n))) => n,
            Ok(Ok(Written::TooLarge)) => {
                return Err(error(StatusCode::PAYLOAD_TOO_LARGE, "too_large"));
            }
            Ok(Ok(Written::Broken)) | Err(_) => {
                return Err(error(StatusCode::BAD_REQUEST, "broken"));
            }
            Ok(Err(e)) => return Err(internal(&e)),
        };
        let to = self.offset + i64::try_from(written).unwrap_or(i64::MAX);
        match store::advance(self.db, self.id, self.token, self.offset, to).await {
            Ok(true) => Ok((to, upload.size)),
            Ok(false) => Err(error(StatusCode::CONFLICT, "busy")),
            Err(e) => Err(internal(&e)),
        }
    }
}

/// `PATCH /projects/{p}/uploads/{u}` with `Upload-Offset`: the upload after the chunk.
async fn append(
    State(state): State<UploadState>,
    UrlPath((project, id)): UrlPath<(String, String)>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let (auth, uploads, user) = match guard(&state, &headers, &project).await {
        Ok(g) => g,
        Err(res) => return res,
    };
    let Some(offset) = headers
        .get("upload-offset")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|o| *o >= 0)
    else {
        return error(StatusCode::BAD_REQUEST, "offset_required");
    };
    // One writer at a time, across API instances: the lease of the row, by its token.
    let Ok(token) = ids::upload_id() else {
        return internal(&"no randomness");
    };
    match store::claim(auth.db(), &id, &project, user.id, offset, &token).await {
        Ok(true) => {}
        Ok(false) => {
            return match store::one(auth.db(), &id, &project, user.id).await {
                Ok(None) => error(StatusCode::NOT_FOUND, "not_found"),
                Ok(Some(u)) if u.state != "receiving" => {
                    with_upload(StatusCode::CONFLICT, "not_receiving", &u)
                }
                Ok(Some(u)) if u.offset != offset => {
                    with_upload(StatusCode::CONFLICT, "offset_mismatch", &u)
                }
                Ok(Some(_)) => error(StatusCode::CONFLICT, "busy"),
                Err(e) => internal(&e),
            };
        }
        Err(e) => return internal(&e),
    }
    let chunk = Chunk {
        db: auth.db(),
        uploads: &uploads,
        id: &id,
        token: &token,
        offset,
    };
    let (to, size) = match chunk.write(body).await {
        Ok(done) => done,
        Err(res) => {
            if let Err(e) = store::release(auth.db(), &id, &token).await {
                tracing::error!(error = %e, "upload: release");
            }
            return res;
        }
    };
    if to == size {
        tokio::spawn(job::run(auth.db().clone(), uploads.clone(), id.clone()));
    }
    match store::one(auth.db(), &id, &project, user.id).await {
        Ok(Some(u)) => personal(Json(u).into_response()),
        Ok(None) => error(StatusCode::NOT_FOUND, "not_found"),
        Err(e) => internal(&e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(v: Value) -> CreateInput {
        serde_json::from_value(v).expect("input")
    }

    fn gdal(name: &str) -> bool {
        gdal::extension(name).is_some()
    }

    #[test]
    fn checks_the_upload_fields() {
        let ok = check(
            &input(json!({ "filename": " a.gpkg ", "size": 10, "title": " Rivers ", "sourceSrs": 2056 })),
            gdal,
        )
        .expect("valid");
        assert_eq!(ok["title"], "Rivers");
        assert_eq!(ok["language"], "en");
        assert_eq!(ok["sourceSrs"], 2056);
        assert_eq!(ok["enableDownload"], false);
        let bad = check(&input(json!({ "filename": "../a.gpkg", "size": 0, "title": " ", "language": "xx", "sourceSrs": 0 })), gdal)
            .expect_err("invalid");
        assert_eq!(bad.get("filename"), Some(&"invalid"));
        assert_eq!(bad.get("size"), Some(&"invalid"));
        assert_eq!(bad.get("title"), Some(&"invalid"));
        assert_eq!(bad.get("language"), Some(&"invalid"));
        assert_eq!(bad.get("sourceSrs"), Some(&"invalid"));
        let fmt =
            check(&input(json!({ "filename": "a.shp", "size": 1 })), gdal).expect_err("format");
        // A hosted file: only when a store takes it.
        let pm = json!({ "filename": "a.pmtiles", "size": 1 });
        assert!(check(&input(pm.clone()), gdal).is_err());
        assert!(check(&input(pm), |n| hosted::extension(n).is_some()).is_ok());
        assert_eq!(fmt.get("filename"), Some(&"unsupported_format"));
        assert!(
            serde_json::from_value::<CreateInput>(
                json!({ "filename": "a.gpkg", "size": 1, "extra": 1 })
            )
            .is_err()
        );
    }
}
