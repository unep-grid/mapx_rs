// SPDX-License-Identifier: GPL-3.0-or-later
//! Upload rows (table `uploads`), typed queries only.

use serde::Serialize;
use serde_json::Value;
use sqlx::PgExecutor;

/// An upload as the API answers it (docs/uploads.md).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Upload {
    pub id: String,
    pub filename: String,
    pub size: i64,
    pub offset: i64,
    pub state: String,
    pub progress: f32,
    pub messages: Value,
    pub source_id: Option<String>,
    pub view_id: Option<String>,
    pub error: Option<Value>,
    pub created_at: String,
    #[serde(skip)]
    pub options: Value,
    #[serde(skip)]
    pub project_id: String,
    #[serde(skip)]
    pub user_id: i64,
}

/// A new upload, receiving.
///
/// # Errors
/// A database error.
pub async fn create(
    db: impl PgExecutor<'_>,
    id: &str,
    project: &str,
    user: i64,
    filename: &str,
    size: i64,
    options: &Value,
) -> sqlx::Result<Upload> {
    sqlx::query_as!(
        Upload,
        r#"insert into uploads (id, project_id, user_id, filename, size, options)
           values ($1, $2, $3, $4, $5, $6)
           returning id, filename, size, received as "offset", state, progress, messages,
                     source_id, view_id, error, to_json(created_at) #>> '{}' as "created_at!",
                     options, project_id, user_id"#,
        id,
        project,
        user,
        filename,
        size,
        options
    )
    .fetch_one(db)
    .await
}

/// The caller's upload in `project`.
///
/// # Errors
/// A database error.
pub async fn one(
    db: impl PgExecutor<'_>,
    id: &str,
    project: &str,
    user: i64,
) -> sqlx::Result<Option<Upload>> {
    sqlx::query_as!(
        Upload,
        r#"select id, filename, size, received as "offset", state, progress, messages,
                  source_id, view_id, error, to_json(created_at) #>> '{}' as "created_at!",
                  options, project_id, user_id
           from uploads where id = $1 and project_id = $2 and user_id = $3"#,
        id,
        project,
        user
    )
    .fetch_optional(db)
    .await
}

/// An upload by id (the import job).
///
/// # Errors
/// A database error.
pub async fn by_id(db: impl PgExecutor<'_>, id: &str) -> sqlx::Result<Option<Upload>> {
    sqlx::query_as!(
        Upload,
        r#"select id, filename, size, received as "offset", state, progress, messages,
                  source_id, view_id, error, to_json(created_at) #>> '{}' as "created_at!",
                  options, project_id, user_id
           from uploads where id = $1"#,
        id
    )
    .fetch_optional(db)
    .await
}

/// The caller's uploads in `project` of the last 24 hours, newest first.
///
/// # Errors
/// A database error.
pub async fn list(db: impl PgExecutor<'_>, project: &str, user: i64) -> sqlx::Result<Vec<Upload>> {
    sqlx::query_as!(
        Upload,
        r#"select id, filename, size, received as "offset", state, progress, messages,
                  source_id, view_id, error, to_json(created_at) #>> '{}' as "created_at!",
                  options, project_id, user_id
           from uploads
           where project_id = $1 and user_id = $2 and created_at > now() - interval '24 hours'
           order by created_at desc, id"#,
        project,
        user
    )
    .fetch_all(db)
    .await
}

/// Moves the offset from `from` to `to` while receiving; at the end, queued.
/// False when the upload is no longer at `from` or no longer receiving.
///
/// # Errors
/// A database error.
pub async fn advance(db: impl PgExecutor<'_>, id: &str, from: i64, to: i64) -> sqlx::Result<bool> {
    let r = sqlx::query!(
        "update uploads set received = $3,
                state = case when $3 = size then 'queued' else 'receiving' end,
                updated_at = now()
         where id = $1 and received = $2 and state = 'receiving' and $3 <= size",
        id,
        from,
        to
    )
    .execute(db)
    .await?;
    Ok(r.rows_affected() == 1)
}

/// Queued → importing; false when it was canceled meanwhile.
///
/// # Errors
/// A database error.
pub async fn start(db: impl PgExecutor<'_>, id: &str) -> sqlx::Result<bool> {
    let r = sqlx::query!(
        "update uploads set state = 'importing', updated_at = now() where id = $1 and state = 'queued'",
        id
    )
    .execute(db)
    .await?;
    Ok(r.rows_affected() == 1)
}

/// The conversion percentage.
///
/// # Errors
/// A database error.
pub async fn progress(db: impl PgExecutor<'_>, id: &str, value: f32) -> sqlx::Result<()> {
    sqlx::query!(
        "update uploads set progress = $2, updated_at = now() where id = $1 and state = 'importing'",
        id,
        value
    )
    .execute(db)
    .await?;
    Ok(())
}

/// Importing → done, with what it made.
///
/// # Errors
/// A database error.
pub async fn done(
    db: impl PgExecutor<'_>,
    id: &str,
    source: &str,
    view: Option<&str>,
    messages: &Value,
) -> sqlx::Result<()> {
    sqlx::query!(
        "update uploads set state = 'done', progress = 100, source_id = $2, view_id = $3,
                messages = $4, updated_at = now()
         where id = $1",
        id,
        source,
        view,
        messages
    )
    .execute(db)
    .await?;
    Ok(())
}

/// → failed, with its error.
///
/// # Errors
/// A database error.
pub async fn failed(
    db: impl PgExecutor<'_>,
    id: &str,
    error: &Value,
    messages: &Value,
) -> sqlx::Result<()> {
    sqlx::query!(
        "update uploads set state = 'failed', error = $2, messages = $3, updated_at = now() where id = $1",
        id,
        error,
        messages
    )
    .execute(db)
    .await?;
    Ok(())
}

/// Cancels an upload that is not importing; its state before, None when missing.
///
/// # Errors
/// A database error.
pub async fn cancel(
    db: impl PgExecutor<'_>,
    id: &str,
    project: &str,
    user: i64,
) -> sqlx::Result<Option<String>> {
    let row = sqlx::query!(
        r#"with before as (select state from uploads
                           where id = $1 and project_id = $2 and user_id = $3 for update)
           update uploads u
           set state = case when b.state in ('receiving', 'queued') then 'canceled' else b.state end,
               updated_at = now()
           from before b where u.id = $1
           returning b.state as "before!""#,
        id,
        project,
        user
    )
    .fetch_optional(db)
    .await?;
    Ok(row.map(|r| r.before))
}

/// At start: uploads this API was converting stopped with it.
///
/// # Errors
/// A database error.
pub async fn interrupt_running(db: impl PgExecutor<'_>) -> sqlx::Result<u64> {
    let r = sqlx::query!(
        r#"update uploads set state = 'failed', error = '{"code":"interrupted"}'::jsonb, updated_at = now()
           where state in ('queued', 'importing')"#
    )
    .execute(db)
    .await?;
    Ok(r.rows_affected())
}

/// Uploads left receiving for a day are canceled.
///
/// # Errors
/// A database error.
pub async fn expire_receiving(db: impl PgExecutor<'_>) -> sqlx::Result<u64> {
    let r = sqlx::query!(
        "update uploads set state = 'canceled', updated_at = now()
         where state = 'receiving' and updated_at < now() - interval '24 hours'"
    )
    .execute(db)
    .await?;
    Ok(r.rows_affected())
}

/// Ids of uploads whose file is no longer needed (ended).
///
/// # Errors
/// A database error.
pub async fn ended_ids(db: impl PgExecutor<'_>) -> sqlx::Result<Vec<String>> {
    sqlx::query_scalar!("select id from uploads where state in ('done', 'failed', 'canceled')")
        .fetch_all(db)
        .await
}

/// Tables left in the staging schema (no import runs at start).
///
/// # Errors
/// A database error.
pub async fn staged_tables(db: impl PgExecutor<'_>) -> sqlx::Result<Vec<String>> {
    sqlx::query_scalar!(
        r#"select tablename as "name!" from pg_tables where schemaname = 'upload_staging'
             and mapx_is_upload_source_id(tablename)"#
    )
    .fetch_all(db)
    .await
}
