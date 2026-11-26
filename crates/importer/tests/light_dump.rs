// SPDX-License-Identifier: GPL-3.0-or-later
//! Import the legacy light dump twice into a scratch target database.
//!
//! Needs the dev stack (`npm run stack:up`) with the light dump restored in
//! `mapx_legacy` (`npm run legacy:restore`). The legacy URL comes from
//! `MAPX_LEGACY_DATABASE_URL`, else from the running `db` container of the
//! `mapx-rs` compose project. When neither is available the test prints why
//! on the terminal and skips. The target is always `mapx_import_test` on the
//! same server, recreated by this test; it is never the legacy database.

use std::io::Write;
use std::path::Path;
use std::process::Command;

use mapx_importer::{DbUrl, Options};
use sqlx::PgPool;

const TEST_DB: &str = "mapx_import_test";
const TEST_DB_COMMENT: &str = "mapx importer test";

/// Print on the terminal, past the test harness output capture.
fn notice(msg: &str) {
    let _ = writeln!(std::io::stderr(), "light_dump: {msg}");
}

fn compose(args: &[&str]) -> Option<String> {
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docker/compose.yml");
    let out = Command::new("docker")
        .args(["compose", "-p", "mapx-rs", "-f"])
        .arg(file)
        .args(args)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8(out.stdout).ok()?.trim().to_owned();
    (!s.is_empty()).then_some(s)
}

/// Legacy URL from the environment or the running dev stack.
fn legacy_url() -> Result<String, &'static str> {
    if let Ok(url) = std::env::var("MAPX_LEGACY_DATABASE_URL") {
        return Ok(url);
    }
    let port = compose(&["port", "db", "5432"]).ok_or("dev stack db not running")?;
    let port = port.rsplit(':').next().unwrap_or_default().to_owned();
    let user = compose(&["exec", "-T", "db", "printenv", "POSTGRES_USER"])
        .ok_or("cannot read db user from the container")?;
    let password = compose(&["exec", "-T", "db", "printenv", "POSTGRES_PASSWORD"])
        .ok_or("cannot read db password from the container")?;
    let mut url = url::Url::parse("postgres://127.0.0.1/mapx_legacy").map_err(|_| "bad url")?;
    url.set_username(&user).map_err(|()| "bad user")?;
    url.set_password(Some(&password))
        .map_err(|()| "bad password")?;
    url.set_port(port.parse().ok()).map_err(|()| "bad port")?;
    Ok(url.to_string())
}

fn with_database(url: &str, db: &str) -> String {
    let mut u = url::Url::parse(url).expect("valid legacy url");
    u.set_path(db);
    u.to_string()
}

/// Recreate the scratch target database; refuse one this test did not make.
async fn recreate_test_db(admin: &PgPool) {
    let comment = sqlx::query_scalar!(
        "select shobj_description(oid, 'pg_database') from pg_database where datname = $1",
        TEST_DB
    )
    .fetch_optional(admin)
    .await
    .expect("read test db comment");
    if let Some(comment) = comment {
        assert_eq!(
            comment.as_deref(),
            Some(TEST_DB_COMMENT),
            "{TEST_DB} exists and was not created by this test"
        );
        sqlx::query!("drop database mapx_import_test with (force)")
            .execute(admin)
            .await
            .expect("drop test db");
    }
    sqlx::query!("create database mapx_import_test")
        .execute(admin)
        .await
        .expect("create test db");
    sqlx::query!("comment on database mapx_import_test is 'mapx importer test'")
        .execute(admin)
        .await
        .expect("comment test db");
}

#[tokio::test]
async fn imports_light_dump_idempotently() {
    let legacy = match legacy_url() {
        Ok(url) => url,
        Err(why) => {
            notice(&format!("skipped: {why}"));
            return;
        }
    };
    let Ok(legacy_pool) = PgPool::connect(&legacy).await else {
        notice("skipped: legacy database mapx_legacy unreachable");
        return;
    };
    let restored =
        sqlx::query_scalar!("select to_regclass('public.mx_views') is not null as \"ok!\"")
            .fetch_one(&legacy_pool)
            .await
            .unwrap_or(false);
    legacy_pool.close().await;
    if !restored {
        notice("skipped: legacy dump not restored (npm run legacy:restore)");
        return;
    }

    let admin = PgPool::connect(&with_database(&legacy, "postgres"))
        .await
        .expect("connect to admin database");
    recreate_test_db(&admin).await;
    admin.close().await;

    let opts = Options {
        legacy: DbUrl::parse(&legacy).expect("legacy url"),
        target: DbUrl::parse(&with_database(&legacy, TEST_DB)).expect("target url"),
        fdw_host: None,
        fdw_port: None,
        layer_checksums: true,
    };
    let first = mapx_importer::run(&opts).await.expect("first import");
    notice(&format!("first run, failures={}", first.failures()));
    assert_eq!(first.exit_code(), 0, "first import:\n{first}");
    let users = first
        .entities
        .iter()
        .find(|e| e.name == "users")
        .expect("users");
    assert!(users.imported > 0);
    assert!(first.layers.copied_tables > 0);
    assert_eq!(first.layers.copied_tables, first.layers.legacy_tables);
    assert!(first.fingerprint.contains_key("layers"));

    let second = mapx_importer::run(&opts).await.expect("second import");
    assert_eq!(second.exit_code(), 0, "second import:\n{second}");
    assert_eq!(
        first, second,
        "second run must yield the same state and report"
    );
    notice("second run identical to the first");
}

#[test]
fn binary_reports_errors_with_exit_line() {
    let out = Command::new(env!("CARGO_BIN_EXE_mapx-importer"))
        .env(
            "MAPX_LEGACY_DATABASE_URL",
            "postgres://u@127.0.0.1:1/legacy",
        )
        .env("MAPX_DATABASE_URL", "postgres://u@127.0.0.1:1/target")
        .output()
        .expect("run importer");
    let stdout = String::from_utf8_lossy(&out.stdout);
    assert_eq!(out.status.code(), Some(2));
    assert!(stdout.starts_with("error: "), "{stdout}");
    assert_eq!(stdout.lines().last(), Some("import exit=2"));
}

#[test]
fn binary_refuses_same_database() {
    let url = "postgres://u@127.0.0.1:1/same";
    let out = Command::new(env!("CARGO_BIN_EXE_mapx-importer"))
        .env("MAPX_LEGACY_DATABASE_URL", url)
        .env("MAPX_DATABASE_URL", url)
        .output()
        .expect("run importer");
    let stdout = String::from_utf8_lossy(&out.stdout);
    assert!(stdout.contains("same database"), "{stdout}");
    assert_eq!(stdout.lines().last(), Some("import exit=2"));
}
