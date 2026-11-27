// SPDX-License-Identifier: GPL-3.0-or-later
//! Auth tables (`migrations/20261127000001_auth.sql`): typed sqlx queries.

use sqlx::PgPool;

/// A signed-in user.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct User {
    pub id: i64,
    pub email: String,
    pub language: Option<String>,
}

/// Outcome of checking a code.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Check {
    /// Right code: consumed; the user is created or validated.
    Valid(User),
    /// No pending code, or expired.
    Missing,
    /// Wrong code; `locked` once the attempts are used up (code removed).
    Wrong { locked: bool },
}

/// Store a new code for `email`, replacing a pending one; drop expired codes.
///
/// # Errors
/// Database errors.
pub async fn put_code(db: &PgPool, email: &str, digest: &[u8], ttl_secs: f64) -> sqlx::Result<()> {
    sqlx::query!("delete from auth_codes where expires_at < now()")
        .execute(db)
        .await?;
    sqlx::query!(
        "insert into auth_codes (email, code_hash, expires_at)
         values ($1::text::citext, $2, now() + $3 * interval '1 second')
         on conflict (email) do update
           set code_hash = excluded.code_hash, expires_at = excluded.expires_at,
               attempts = 0, created_at = now()",
        email,
        digest,
        ttl_secs,
    )
    .execute(db)
    .await?;
    Ok(())
}

/// Check `digest` against the pending code of `email`, counting the attempt.
///
/// # Errors
/// Database errors.
pub async fn check_code(
    db: &PgPool,
    email: &str,
    digest: &[u8],
    language: &str,
    max_attempts: i32,
) -> sqlx::Result<Check> {
    let mut tx = db.begin().await?;
    let row = sqlx::query!(
        r#"select code_hash, expires_at > now() as "fresh!", attempts
           from auth_codes where email = $1::text::citext for update"#,
        email,
    )
    .fetch_optional(&mut *tx)
    .await?;
    let Some(row) = row else {
        return Ok(Check::Missing);
    };
    if !row.fresh {
        sqlx::query!(
            "delete from auth_codes where email = $1::text::citext",
            email
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        return Ok(Check::Missing);
    }
    if row.code_hash != digest {
        let locked = row.attempts + 1 >= max_attempts;
        if locked {
            sqlx::query!(
                "delete from auth_codes where email = $1::text::citext",
                email
            )
            .execute(&mut *tx)
            .await?;
        } else {
            sqlx::query!(
                "update auth_codes set attempts = attempts + 1 where email = $1::text::citext",
                email
            )
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        return Ok(Check::Wrong { locked });
    }
    sqlx::query!(
        "delete from auth_codes where email = $1::text::citext",
        email
    )
    .execute(&mut *tx)
    .await?;
    let user = sqlx::query_as!(
        User,
        r#"insert into users (email, is_validated, validated_at, last_visit_at, language)
           values ($1::text::citext, true, now(), now(), $2)
           on conflict (email) do update
             set is_validated = true,
                 validated_at = coalesce(users.validated_at, now()),
                 last_visit_at = now()
           returning id, email::text as "email!", language"#,
        email,
        language,
    )
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Check::Valid(user))
}

/// Open a session for `user_id`; drop expired sessions.
///
/// # Errors
/// Database errors.
pub async fn open_session(
    db: &PgPool,
    digest: &[u8],
    user_id: i64,
    ttl_secs: f64,
) -> sqlx::Result<()> {
    sqlx::query!("delete from sessions where expires_at < now()")
        .execute(db)
        .await?;
    sqlx::query!(
        "insert into sessions (token_hash, user_id, expires_at)
         values ($1, $2, now() + $3 * interval '1 second')",
        digest,
        user_id,
        ttl_secs,
    )
    .execute(db)
    .await?;
    Ok(())
}

/// The user of a live session, marking it seen.
///
/// # Errors
/// Database errors.
pub async fn session_user(db: &PgPool, digest: &[u8]) -> sqlx::Result<Option<User>> {
    sqlx::query_as!(
        User,
        r#"update sessions s set last_seen_at = now()
           from users u
           where s.token_hash = $1 and s.expires_at > now() and u.id = s.user_id
           returning u.id, u.email::text as "email!", u.language"#,
        digest,
    )
    .fetch_optional(db)
    .await
}

/// End a session (no error when it is already gone).
///
/// # Errors
/// Database errors.
pub async fn close_session(db: &PgPool, digest: &[u8]) -> sqlx::Result<()> {
    sqlx::query!("delete from sessions where token_hash = $1", digest)
        .execute(db)
        .await?;
    Ok(())
}
