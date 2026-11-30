// SPDX-License-Identifier: GPL-3.0-or-later
//! Auth tables (`migrations/20261127000001_auth.sql`): typed sqlx queries.

use sqlx::PgPool;

use super::secret;

/// A signed-in user.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct User {
    pub id: i64,
    pub email: String,
    pub language: Option<String>,
    /// Administers every project: set from the configuration by `Auth`,
    /// never stored (docs/auth.md, "Roles").
    #[serde(rename = "isRoot")]
    pub is_root: bool,
    /// May create projects: root, or an id of `MAPX_PROJECT_CREATOR_IDS`
    /// (legacy Helm `projectCreators`); set by `Auth`, never stored.
    #[serde(rename = "isProjectCreator")]
    pub is_project_creator: bool,
    /// Writes custom code views and dashboards: an id of `MAPX_DEVELOPER_IDS`
    /// (legacy developer role, `config$dev$members`); set by `Auth`, never stored.
    #[serde(rename = "isDeveloper")]
    pub is_developer: bool,
}

/// Outcome of a sign-in attempt. Why a code was refused (none pending,
/// expired, wrong, attempts used up) is not told apart outside: it would
/// show whether an address has a login in progress.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SignIn {
    /// Right code: consumed, user created or validated, session opened.
    Valid(User),
    Refused,
}

/// What a sign-in needs besides the database.
#[derive(Debug, Clone, Copy)]
pub struct Attempt<'a> {
    pub key: &'a [u8],
    pub email: &'a str,
    pub code: &'a str,
    pub language: &'a str,
    pub max_attempts: i32,
    pub token_digest: &'a [u8],
    pub session_ttl_secs: f64,
}

/// The address an existing account was registered with: codes go there,
/// never to another spelling of it.
///
/// # Errors
/// Database errors.
pub async fn account_email(db: &PgPool, email: &str) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar!(
        r#"select email::text as "email!" from users where email = $1::text::citext"#,
        email
    )
    .fetch_optional(db)
    .await
}

/// Store a new code mailed to `sent_to` (that exact spelling), replacing a
/// pending one for the same email; drop expired codes.
///
/// # Errors
/// Database errors.
pub async fn put_code(
    db: &PgPool,
    sent_to: &str,
    digest: &[u8],
    ttl_secs: f64,
) -> sqlx::Result<()> {
    sqlx::query!("delete from auth_codes where expires_at < now()")
        .execute(db)
        .await?;
    sqlx::query!(
        "insert into auth_codes (email, sent_to, code_hash, expires_at)
         values ($1::text::citext, $1, $2, now() + $3 * interval '1 second')
         on conflict (email) do update
           set sent_to = excluded.sent_to, code_hash = excluded.code_hash,
               expires_at = excluded.expires_at, attempts = 0, created_at = now()",
        sent_to,
        digest,
        ttl_secs,
    )
    .execute(db)
    .await?;
    Ok(())
}

/// Check the code and, when right, consume it, create or validate the user
/// and open the session, all in one transaction: a failure leaves the code
/// usable. A wrong code counts one attempt; the last allowed one drops it.
///
/// # Errors
/// Database errors.
pub async fn sign_in(db: &PgPool, a: Attempt<'_>) -> sqlx::Result<SignIn> {
    let mut tx = db.begin().await?;
    let row = sqlx::query!(
        r#"select code_hash, sent_to, expires_at > now() as "fresh!", attempts
           from auth_codes where email = $1::text::citext for update"#,
        a.email,
    )
    .fetch_optional(&mut *tx)
    .await?;
    let Some(row) = row else {
        tx.rollback().await?;
        return Ok(SignIn::Refused);
    };
    let right = row.fresh && secret::code_matches(a.key, &row.sent_to, a.code, &row.code_hash);
    if !right {
        if !row.fresh || row.attempts + 1 >= a.max_attempts {
            sqlx::query!(
                "delete from auth_codes where email = $1::text::citext",
                a.email
            )
            .execute(&mut *tx)
            .await?;
        } else {
            sqlx::query!(
                "update auth_codes set attempts = attempts + 1 where email = $1::text::citext",
                a.email
            )
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        return Ok(SignIn::Refused);
    }
    sqlx::query!(
        "delete from auth_codes where email = $1::text::citext",
        a.email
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
           -- The code proves only the mailbox it went to: an account registered
           -- meanwhile under another spelling is not signed in.
           where users.email::text = excluded.email::text
             -- a disabled account (root's users tools) never signs in
             and not users.is_hidden
           returning id, email::text as "email!", language, false as "is_root!", false as "is_project_creator!", false as "is_developer!""#,
        row.sent_to,
        a.language,
    )
    .fetch_optional(&mut *tx)
    .await?;
    let Some(user) = user else {
        tx.rollback().await?;
        return Ok(SignIn::Refused);
    };
    sqlx::query!("delete from sessions where expires_at < now()")
        .execute(&mut *tx)
        .await?;
    sqlx::query!(
        "insert into sessions (token_hash, user_id, expires_at)
         values ($1, $2, now() + $3 * interval '1 second')",
        a.token_digest,
        user.id,
        a.session_ttl_secs,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(SignIn::Valid(user))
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
             -- a disabled account (root's users tools) has no session
             and not u.is_hidden
           returning u.id, u.email::text as "email!", u.language, false as "is_root!", false as "is_project_creator!", false as "is_developer!""#,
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
