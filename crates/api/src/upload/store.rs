// SPDX-License-Identifier: GPL-3.0-or-later
//! Upload rows (table `uploads`), typed queries only.

use serde::Serialize;
use serde_json::Value;
use sqlx::{PgConnection, PgExecutor, PgPool};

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
    /// Last change: the app tells an upload ended while it was away.
    pub updated_at: String,
    #[serde(skip)]
    pub options: Value,
    #[serde(skip)]
    pub project_id: String,
    #[serde(skip)]
    pub user_id: i64,
}

/// The quotas of active uploads (receiving, queued, importing).
#[derive(Debug, Clone, Copy)]
pub struct Quotas {
    /// Active uploads per user.
    pub per_user: i64,
    /// Bytes of all active uploads together (the upload volume).
    pub total_bytes: i64,
}

/// What [`create`] did.
pub enum Created {
    Done(Box<Upload>),
    /// The user has `per_user` active uploads.
    TooMany,
    /// The active uploads would pass `total_bytes`.
    Full,
}

/// What a new upload starts with.
#[derive(Clone, Copy)]
pub struct New<'a> {
    pub id: &'a str,
    pub project: &'a str,
    pub user: i64,
    pub filename: &'a str,
    pub size: i64,
    pub options: &'a Value,
}

/// A new upload, receiving, within the quotas (checked under one lock).
///
/// # Errors
/// A database error.
pub async fn create(db: &PgPool, new: &New<'_>, quotas: Quotas) -> sqlx::Result<Created> {
    let New {
        id,
        project,
        user,
        filename,
        size,
        options,
    } = *new;
    let mut tx = db.begin().await?;
    sqlx::query!("select pg_advisory_xact_lock(hashtext('mapx.uploads'))")
        .execute(&mut *tx)
        .await?;
    let active = sqlx::query!(
        r#"select coalesce(sum(size), 0)::bigint as "bytes!",
                  count(*) filter (where user_id = $1) as "mine!"
           from uploads where state in ('receiving', 'queued', 'importing')"#,
        user
    )
    .fetch_one(&mut *tx)
    .await?;
    if active.mine >= quotas.per_user {
        tx.rollback().await?;
        return Ok(Created::TooMany);
    }
    if active.bytes + size > quotas.total_bytes {
        tx.rollback().await?;
        return Ok(Created::Full);
    }
    let upload = sqlx::query_as!(
        Upload,
        r#"insert into uploads (id, project_id, user_id, filename, size, options)
           values ($1, $2, $3, $4, $5, $6)
           returning id, filename, size, received as "offset", state, progress, messages,
                     source_id, view_id, error, to_json(created_at) #>> '{}' as "created_at!", to_json(updated_at) #>> '{}' as "updated_at!",
                     options, project_id, user_id"#,
        id,
        project,
        user,
        filename,
        size,
        options
    )
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Created::Done(Box::new(upload)))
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
                  source_id, view_id, error, to_json(created_at) #>> '{}' as "created_at!", to_json(updated_at) #>> '{}' as "updated_at!",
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
                  source_id, view_id, error, to_json(created_at) #>> '{}' as "created_at!", to_json(updated_at) #>> '{}' as "updated_at!",
                  options, project_id, user_id
           from uploads where id = $1"#,
        id
    )
    .fetch_optional(db)
    .await
}

/// The caller's last 100 uploads in `project` of the last 24 hours, newest first.
///
/// # Errors
/// A database error.
pub async fn list(db: impl PgExecutor<'_>, project: &str, user: i64) -> sqlx::Result<Vec<Upload>> {
    sqlx::query_as!(
        Upload,
        r#"select id, filename, size, received as "offset", state, progress, messages,
                  source_id, view_id, error, to_json(created_at) #>> '{}' as "created_at!", to_json(updated_at) #>> '{}' as "updated_at!",
                  options, project_id, user_id
           from uploads
           where project_id = $1 and user_id = $2 and created_at > now() - interval '24 hours'
           order by created_at desc, id
           limit 100"#,
        project,
        user
    )
    .fetch_all(db)
    .await
}

/// Takes the write lease of the caller's upload, receiving at `offset`, for
/// ten minutes, with `token`; false when it is missing, elsewhere or leased.
///
/// # Errors
/// A database error.
pub async fn claim(
    db: impl PgExecutor<'_>,
    id: &str,
    project: &str,
    user: i64,
    offset: i64,
    token: &str,
) -> sqlx::Result<bool> {
    let r = sqlx::query!(
        "update uploads set lease_until = now() + interval '10 minutes', lease_token = $5,
                updated_at = now()
         where id = $1 and project_id = $2 and user_id = $3 and state = 'receiving'
           and received = $4 and (lease_until is null or lease_until < now())",
        id,
        project,
        user,
        offset,
        token
    )
    .execute(db)
    .await?;
    Ok(r.rows_affected() == 1)
}

/// Gives the lease of `token` back without writing.
///
/// # Errors
/// A database error.
pub async fn release(db: impl PgExecutor<'_>, id: &str, token: &str) -> sqlx::Result<()> {
    sqlx::query!(
        "update uploads set lease_until = null, lease_token = null where id = $1 and lease_token = $2",
        id,
        token
    )
    .execute(db)
    .await?;
    Ok(())
}

/// Moves the offset from `from` to `to` and gives the lease of `token` back;
/// at the end, queued. False when the lease is no longer this one's, or the
/// upload no longer at `from` or receiving.
///
/// # Errors
/// A database error.
pub async fn advance(
    db: impl PgExecutor<'_>,
    id: &str,
    token: &str,
    from: i64,
    to: i64,
) -> sqlx::Result<bool> {
    let r = sqlx::query!(
        "update uploads set received = $4, lease_until = null, lease_token = null,
                state = case when $4 = size then 'queued' else 'receiving' end,
                updated_at = now()
         where id = $1 and lease_token = $2 and lease_until >= now()
           and received = $3 and state = 'receiving' and $4 <= size",
        id,
        token,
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

/// Importing → done, with what it made: in the publish transaction. False
/// when the upload is no longer importing.
///
/// # Errors
/// A database error.
pub async fn done(
    tx: &mut PgConnection,
    id: &str,
    source: &str,
    view: Option<&str>,
    messages: &Value,
) -> sqlx::Result<bool> {
    let r = sqlx::query!(
        "update uploads set state = 'done', progress = 100, source_id = $2, view_id = $3,
                messages = $4, updated_at = now()
         where id = $1 and state = 'importing'",
        id,
        source,
        view,
        messages
    )
    .execute(tx)
    .await?;
    Ok(r.rows_affected() == 1)
}

/// Importing → failed, with its error.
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
        "update uploads set state = 'failed', error = $2, messages = $3, updated_at = now()
         where id = $1 and state = 'importing'",
        id,
        error,
        messages
    )
    .execute(db)
    .await?;
    Ok(())
}

/// Cancels an upload that is neither importing nor being written; its state
/// before (`busy` while a chunk is written), None when missing.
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
        r#"with before as (select case when lease_until >= now() then 'busy' else state end as state
                           from uploads
                           where id = $1 and project_id = $2 and user_id = $3 for update)
           update uploads u
           set state = case when b.state in ('receiving', 'queued') then 'canceled' else u.state end,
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

/// Imports that cannot be running: all of them at start (none runs yet), and
/// later those idle for `idle_minutes` (importing) or a day (queued: the job
/// was lost). They end as failed, `interrupted`.
///
/// # Errors
/// A database error.
pub async fn interrupt(db: impl PgExecutor<'_>, all: bool, idle_minutes: i32) -> sqlx::Result<u64> {
    let r = sqlx::query!(
        r#"update uploads set state = 'failed', error = '{"code":"interrupted"}'::jsonb, updated_at = now()
           where state in ('queued', 'importing')
             and ($1 or (state = 'importing' and updated_at < now() - make_interval(mins => $2))
                     or (state = 'queued' and updated_at < now() - interval '24 hours'))"#,
        all,
        idle_minutes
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
         where state = 'receiving' and updated_at < now() - interval '24 hours'
           and (lease_until is null or lease_until < now())"
    )
    .execute(db)
    .await?;
    Ok(r.rows_affected())
}

/// Which of `ids` are active uploads (their file is still needed).
///
/// # Errors
/// A database error.
pub async fn active_among(db: impl PgExecutor<'_>, ids: &[String]) -> sqlx::Result<Vec<String>> {
    sqlx::query_scalar!(
        "select id from uploads where id = any($1) and state in ('receiving', 'queued', 'importing')",
        ids
    )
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
