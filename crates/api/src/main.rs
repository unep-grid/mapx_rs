// SPDX-License-Identifier: GPL-3.0-or-later
//! MapX API server entry point.

use std::env::VarError;
use std::io::{Error, ErrorKind};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};

use tracing_subscriber::EnvFilter;

const DEFAULT_ADDR: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 3000);

/// Listen address from `MAPX_API_ADDR`; the default applies only when unset.
fn listen_addr(var: Result<String, VarError>) -> std::io::Result<SocketAddr> {
    match var {
        Err(VarError::NotPresent) => Ok(DEFAULT_ADDR),
        Err(VarError::NotUnicode(_)) => Err(Error::new(
            ErrorKind::InvalidInput,
            "MAPX_API_ADDR is not valid Unicode",
        )),
        Ok(s) => s.parse().map_err(|e| {
            Error::new(
                ErrorKind::InvalidInput,
                format!("invalid MAPX_API_ADDR {s:?}: {e}"),
            )
        }),
    }
}

/// API configuration from the environment. An unset or empty
/// `MAPX_S3_PROXY_BASE_URL` disables the asset proxy; a malformed one is fatal.
fn config(s3_base: Result<String, VarError>) -> std::io::Result<mapx_api::Config> {
    let s3 = match s3_base {
        Err(VarError::NotPresent) => None,
        Err(VarError::NotUnicode(_)) => {
            return Err(Error::new(
                ErrorKind::InvalidInput,
                "MAPX_S3_PROXY_BASE_URL is not valid Unicode",
            ));
        }
        Ok(s) if s.trim().is_empty() => None,
        Ok(s) => Some(
            mapx_api::s3::S3Proxy::new(s.trim())
                .map_err(|e| Error::new(ErrorKind::InvalidInput, e.to_string()))?,
        ),
    };
    if s3.is_none() {
        tracing::warn!("MAPX_S3_PROXY_BASE_URL unset: /s3 answers 503");
    }
    Ok(mapx_api::Config {
        s3,
        auth: None,
        default_project: var("MAPX_PROJECT_DEFAULT"),
        app_url: var("MAPX_APP_URL"),
        search: None,
        upload: None,
        objects: None,
    })
}

/// Search needs `MAPX_SEARCH_URL` and `MAPX_SEARCH_KEY`; without them `/search` answers 503.
/// `MAPX_SEARCH_PUBLIC_URL`: the public search address given by `/search/config`.
fn search_from_env() -> std::io::Result<Option<mapx_api::search::Search>> {
    let (Some(url), Some(key)) = (var("MAPX_SEARCH_URL"), var("MAPX_SEARCH_KEY")) else {
        tracing::warn!("MAPX_SEARCH_URL or MAPX_SEARCH_KEY unset: /search answers 503");
        return Ok(None);
    };
    let search = mapx_api::search::Search::new(&url, &key)
        .map_err(|e| Error::new(ErrorKind::InvalidInput, e))?;
    // The address aggregators use with the search-only key (docs/search.md).
    Ok(Some(match var("MAPX_SEARCH_PUBLIC_URL") {
        Some(public) => search.with_public_url(&public),
        None => search,
    }))
}

/// Uploads need `MAPX_UPLOAD_DIR` (a writable directory) and `MAPX_DATABASE_URL`
/// (GDAL writes there); without them uploads answer 503 (docs/uploads.md).
/// Limits: `MAPX_UPLOAD_MAX_BYTES` (200 MiB a file), `MAPX_UPLOAD_TIMEOUT_MIN` (30),
/// `MAPX_UPLOAD_MAX_FEATURES` (5 000 000), `MAPX_UPLOAD_MAX_TABLE_BYTES` (5 GiB
/// in the database), `MAPX_UPLOAD_ACTIVE_PER_USER` (10) and
/// `MAPX_UPLOAD_DISK_MAX_BYTES` (20 GiB of active uploads together).
/// Hosted files (`PMTiles`) with an object store, at most
/// `MAPX_UPLOAD_MAX_HOSTED_BYTES` each (10 GiB).
fn upload_from_env(
    objects: Option<mapx_api::hosted::Objects>,
) -> std::io::Result<Option<mapx_api::upload::Uploads>> {
    let (Some(dir), Some(db_url)) = (var("MAPX_UPLOAD_DIR"), var("MAPX_DATABASE_URL")) else {
        tracing::warn!("MAPX_UPLOAD_DIR or MAPX_DATABASE_URL unset: uploads answer 503");
        return Ok(None);
    };
    std::fs::create_dir_all(&dir)?;
    let number = |name: &str| -> std::io::Result<Option<u64>> {
        var(name)
            .map(|v| {
                v.parse::<u64>().ok().filter(|n| *n > 0).ok_or_else(|| {
                    Error::new(
                        ErrorKind::InvalidInput,
                        format!("{name}: a positive integer"),
                    )
                })
            })
            .transpose()
    };
    let mut uploads = mapx_api::upload::Uploads::new(dir, &db_url).map_err(invalid)?;
    if let Some(max) = number("MAPX_UPLOAD_MAX_BYTES")? {
        uploads = uploads.with_max_bytes(max);
    }
    if let Some(min) = number("MAPX_UPLOAD_TIMEOUT_MIN")? {
        uploads = uploads.with_timeout(std::time::Duration::from_secs(min * 60));
    }
    if let Some(n) = number("MAPX_UPLOAD_MAX_FEATURES")? {
        uploads = uploads.with_max_features(n);
    }
    if let Some(n) = number("MAPX_UPLOAD_MAX_TABLE_BYTES")? {
        uploads = uploads.with_max_table_bytes(i64::try_from(n).unwrap_or(i64::MAX));
    }
    let per_user = number("MAPX_UPLOAD_ACTIVE_PER_USER")?
        .unwrap_or(mapx_api::upload::DEFAULT_ACTIVE_PER_USER.unsigned_abs());
    let disk = number("MAPX_UPLOAD_DISK_MAX_BYTES")?
        .unwrap_or(mapx_api::upload::DEFAULT_DISK_BYTES.unsigned_abs());
    uploads = uploads.with_quotas(
        i64::try_from(per_user).unwrap_or(i64::MAX),
        i64::try_from(disk).unwrap_or(i64::MAX),
    );
    if let Some(objects) = objects {
        let max = number("MAPX_UPLOAD_MAX_HOSTED_BYTES")?
            .unwrap_or(mapx_api::upload::DEFAULT_MAX_HOSTED_BYTES);
        uploads = uploads.with_objects(objects, max);
    }
    Ok(Some(uploads))
}

/// The object store of hosted files (docs/hosted.md): `MAPX_S3_ENDPOINT`,
/// `MAPX_S3_ACCESS_KEY`, `MAPX_S3_SECRET_KEY`, `MAPX_S3_BUCKET` (`mapx`),
/// `MAPX_S3_REGION` (`us-east-1`). Unset: hosted files are refused. The bucket
/// is created when missing; a store that cannot be reached is said, not fatal.
async fn objects_from_env() -> std::io::Result<Option<mapx_api::hosted::Objects>> {
    let (Some(endpoint), Some(access_key), Some(secret_key)) = (
        var("MAPX_S3_ENDPOINT"),
        var("MAPX_S3_ACCESS_KEY"),
        var("MAPX_S3_SECRET_KEY"),
    ) else {
        tracing::warn!("MAPX_S3_ENDPOINT or its keys unset: hosted files are refused");
        return Ok(None);
    };
    let objects = mapx_api::hosted::Objects::s3(&mapx_api::hosted::S3Config {
        endpoint,
        region: var("MAPX_S3_REGION").unwrap_or_else(|| "us-east-1".into()),
        bucket: var("MAPX_S3_BUCKET").unwrap_or_else(|| "mapx".into()),
        access_key,
        secret_key,
    })
    .map_err(invalid)?;
    if let Err(e) = objects.ensure_bucket().await {
        tracing::warn!(error = %e, "object store: bucket not ready");
    }
    Ok(Some(objects))
}

/// A non-empty, trimmed environment variable.
fn var(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
}

fn invalid(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorKind::InvalidInput, e.to_string())
}

/// Login and sessions need `MAPX_DATABASE_URL`, `MAPX_SMTP_URL` and
/// `MAPX_AUTH_SECRET` (at least 32 random bytes); without them `/auth` answers 503. Migrations run here, before serving.
async fn auth_from_env() -> std::io::Result<Option<mapx_api::auth::Auth>> {
    let (Some(db_url), Some(smtp_url), Some(key)) = (
        var("MAPX_DATABASE_URL"),
        var("MAPX_SMTP_URL"),
        var("MAPX_AUTH_SECRET"),
    ) else {
        tracing::warn!(
            "MAPX_DATABASE_URL, MAPX_SMTP_URL or MAPX_AUTH_SECRET unset: /auth answers 503"
        );
        return Ok(None);
    };
    let from = var("MAPX_MAIL_FROM").unwrap_or_else(|| "MapX <noreply@mapx.rs>".into());
    let mailer = mapx_api::auth::mail::Mailer::smtp(&smtp_url, &from).map_err(invalid)?;
    let db = sqlx::postgres::PgPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(std::time::Duration::from_secs(10))
        .connect(&db_url)
        .await
        .map_err(|e| Error::other(format!("database: {e}")))?;
    mapx_core::db::migrator()
        .run(&db)
        .await
        .map_err(|e| Error::other(format!("migrations: {e}")))?;
    let secure = var("MAPX_COOKIE_SECURE").is_some_and(|v| v == "1");
    let mut limits = mapx_api::auth::Limits::default();
    // Codes per address in ten minutes (default 3); the dev stack raises it
    // for the e2e specs, which sign the same seeded admin in on every run.
    if let Some(n) = var("MAPX_AUTH_CODES_PER_EMAIL") {
        let n: usize = n.parse().ok().filter(|n| *n > 0).ok_or_else(|| {
            Error::new(
                ErrorKind::InvalidInput,
                "MAPX_AUTH_CODES_PER_EMAIL: a positive integer",
            )
        })?;
        limits.per_email =
            mapx_api::auth::limit::Limiter::new(n, std::time::Duration::from_secs(10 * 60));
    }
    // Root user ids (Kubernetes / Helm config, D-16): `[1,17,55]` or
    // `1,17,55`. A wrong value stops the start rather than dropping a root.
    let roots = mapx_api::auth::parse_root_ids(&var("MAPX_ROOT_IDS").unwrap_or_default())
        .map_err(|e| Error::new(ErrorKind::InvalidInput, format!("MAPX_ROOT_IDS: {e}")))?;
    tracing::info!(roots = roots.len(), "auth: root users");
    // Project creators, the same way (legacy Helm `projectCreators`).
    let creators =
        mapx_api::auth::parse_root_ids(&var("MAPX_PROJECT_CREATOR_IDS").unwrap_or_default())
            .map_err(|e| {
                Error::new(
                    ErrorKind::InvalidInput,
                    format!("MAPX_PROJECT_CREATOR_IDS: {e}"),
                )
            })?;
    // Developers, the same way (legacy developer role): custom code views.
    let developers = mapx_api::auth::parse_root_ids(&var("MAPX_DEVELOPER_IDS").unwrap_or_default())
        .map_err(|e| Error::new(ErrorKind::InvalidInput, format!("MAPX_DEVELOPER_IDS: {e}")))?;
    let auth = mapx_api::auth::Auth::new(db, key.as_bytes(), mailer, limits, secure)
        .map_err(invalid)?
        .with_roots(roots)
        .with_creators(creators)
        .with_developers(developers);
    Ok(Some(auth))
}

#[tokio::main]
async fn main() -> std::io::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();
    let listener =
        tokio::net::TcpListener::bind(listen_addr(std::env::var("MAPX_API_ADDR"))?).await?;
    let addr = listener.local_addr()?;
    tracing::info!(%addr, product = %mapx_core::product(), "listening");
    let mut config = config(std::env::var("MAPX_S3_PROXY_BASE_URL"))?;
    config.auth = auth_from_env().await?;
    config.search = search_from_env()?;
    config.objects = objects_from_env().await?;
    config.upload = upload_from_env(config.objects.clone())?;
    if let (Some(auth), Some(upload)) = (&config.auth, &config.upload) {
        // Before serving: a resumed upload must not race the recovery.
        upload
            .recover(auth.db())
            .await
            .map_err(|e| Error::other(format!("uploads: {e}")))?;
        upload.spawn_sweeper(auth.db().clone());
    }
    // The index of public views: rebuilt at start, then every `MAPX_SEARCH_EVERY_MIN` (15) minutes.
    if let (Some(auth), Some(search)) = (&config.auth, &config.search) {
        let minutes = var("MAPX_SEARCH_EVERY_MIN")
            .and_then(|m| m.parse::<u64>().ok())
            .filter(|m| *m > 0)
            .unwrap_or(15);
        mapx_api::search::spawn_indexer(
            auth.db().clone(),
            search.clone(),
            std::time::Duration::from_secs(minutes * 60),
        );
    }
    axum::serve(listener, mapx_api::router(config))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;

    #[test]
    fn unset_addr_uses_default() {
        assert_eq!(
            listen_addr(Err(VarError::NotPresent)).expect("default"),
            DEFAULT_ADDR
        );
    }

    #[test]
    fn valid_addr_is_parsed() {
        let addr = listen_addr(Ok("0.0.0.0:8080".into())).expect("valid");
        assert_eq!(addr.port(), 8080);
    }

    #[test]
    fn malformed_addr_is_an_error() {
        let err = listen_addr(Ok("nope".into())).expect_err("malformed");
        assert_eq!(err.kind(), ErrorKind::InvalidInput);
    }

    #[test]
    fn s3_proxy_is_optional_and_validated() {
        assert!(
            config(Err(VarError::NotPresent))
                .expect("unset")
                .s3
                .is_none()
        );
        assert!(config(Ok("  ".into())).expect("empty").s3.is_none());
        assert!(
            config(Ok("https://store.example/mapx".into()))
                .expect("valid")
                .s3
                .is_some()
        );
        let err = config(Ok("ftp://x".into())).expect_err("malformed");
        assert_eq!(err.kind(), ErrorKind::InvalidInput);
    }

    #[test]
    fn non_unicode_addr_is_an_error() {
        let err = listen_addr(Err(VarError::NotUnicode(OsString::new()))).expect_err("non-unicode");
        assert_eq!(err.kind(), ErrorKind::InvalidInput);
    }
}
