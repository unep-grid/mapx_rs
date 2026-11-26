// SPDX-License-Identifier: GPL-3.0-or-later
//! Import the legacy light dump twice into a scratch target database.
//!
//! Needs the dev stack (`npm run stack:up`) with the light dump restored in
//! `mapx_legacy` (`npm run legacy:restore`). The legacy URL comes from
//! `MAPX_LEGACY_DATABASE_URL`, else from the running `db` container of the
//! `mapx-rs` compose project. When neither is available the test prints why
//! on the terminal and skips, unless `MAPX_REQUIRE_FIXTURE=1` (set by the
//! gate when data paths changed): then it fails. `MAPX_SKIP_FIXTURE=1` (set by
//! the gate when no data path changed) skips it outright. The target is always
//! `mapx_import_test` on the same server, recreated and marked by this test.

use std::io::Write;
use std::path::Path;
use std::process::Command;

use mapx_importer::{DbUrl, Options, TARGET_MARKER};
use sqlx::PgPool;

const TEST_DB: &str = "mapx_import_test";

/// Print on the terminal, past the test harness output capture.
fn notice(msg: &str) {
    let _ = writeln!(std::io::stderr(), "light_dump: {msg}");
}

/// Skip, or fail when the fixture is required.
fn skip(why: &str) {
    assert!(
        std::env::var("MAPX_REQUIRE_FIXTURE").as_deref() != Ok("1"),
        "MAPX_REQUIRE_FIXTURE=1 but {why}"
    );
    notice(&format!("skipped: {why}"));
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

/// Recreate and mark the scratch target; refuse one this test did not make.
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
            Some(TARGET_MARKER),
            "{TEST_DB} exists and is not marked as an import target"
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
    sqlx::query!("comment on database mapx_import_test is 'mapx import target'")
        .execute(admin)
        .await
        .expect("mark test db");
}

/// Editor grants given as JSON numbers and as strings both land.
async fn check_grants(target: &PgPool) {
    let grants = sqlx::query!(
        r#"select l.pid as "pid!",
             (select count(*) from importer.user_ids(l.editors) u (id)
               where exists (select 1 from users where users.id = u.id)) as "expected!",
             (select count(*) from view_version_editors e where e.version_id = l.pid)
               as "actual!"
           from legacy.mx_views l
           where exists (select 1 from jsonb_array_elements(l.editors) e
                         where jsonb_typeof(e) = 'number')"#
    )
    .fetch_all(target)
    .await
    .expect("mixed grants");
    assert!(!grants.is_empty(), "fixture has a numeric editor id");
    for g in &grants {
        assert_eq!(g.expected, g.actual, "grants of one version");
    }
    let string_ids = sqlx::query_scalar!(
        r#"select count(*) as "n!" from legacy.mx_views l,
             jsonb_array_elements(l.editors) e
           where jsonb_typeof(e) = 'string' and e #>> '{}' ~ '^[0-9]+$'"#
    )
    .fetch_one(target)
    .await
    .expect("string ids");
    let editors = sqlx::query_scalar!(r#"select count(*) as "n!" from view_version_editors"#)
        .fetch_one(target)
        .await
        .expect("editors");
    assert!(string_ids > 0 && editors > 0);
}

/// Checks made directly in the target, through a reconnected bridge.
async fn direct_checks(opts: &Options) {
    let fdw = mapx_importer::conn::plan_fdw(&opts.legacy, &opts.target, None, None).expect("fdw");
    let target = PgPool::connect(opts.target.as_str()).await.expect("target");
    sqlx::query_scalar!(
        "select true as \"ok!\" from importer.connect_legacy($1, $2, $3, $4, $5, $6, $7)",
        fdw.host,
        fdw.port.map(i32::from),
        fdw.dbname,
        fdw.user,
        fdw.password,
        fdw.sslmode,
        fdw.sslrootcert,
    )
    .fetch_one(&target)
    .await
    .expect("connect bridge");

    // Every legacy version kept with its pid, item and type; current = max pid.
    let v = sqlx::query!(
        r#"select
             (select count(*) from legacy.mx_views) as "legacy!",
             (select count(*) from legacy.mx_views l join view_versions v
                on v.id = l.pid and v.view_id = l.id and v.type = l.type) as "kept!",
             (select count(*) from views) as "views!",
             (select count(*) from views_current c
                join (select id, max(pid) as pid from legacy.mx_views group by id) l
                  on l.id = c.view_id and l.pid = c.id) as "current!""#
    )
    .fetch_one(&target)
    .await
    .expect("view versions");
    assert_eq!(v.kept, v.legacy);
    assert_eq!(v.current, v.views);
    let s = sqlx::query!(
        r#"select
             (select count(*) from legacy.mx_sources) as "legacy!",
             (select count(*) from legacy.mx_sources l join source_versions v
                on v.id = l.pid and v.source_id = l.id and v.type = l.type) as "kept!""#
    )
    .fetch_one(&target)
    .await
    .expect("source versions");
    assert_eq!(s.kept, s.legacy);

    check_grants(&target).await;

    // A few layers re-checked row by row against the legacy tables.
    let tables = sqlx::query_scalar!(
        r#"select tablename::text as "t!" from pg_tables where schemaname = 'layers'
           order by tablename limit 3"#
    )
    .fetch_all(&target)
    .await
    .expect("layer tables");
    for t in tables {
        let r = sqlx::query!(
            "select rows_legacy, rows_new, buckets_mismatched from importer.verify_layer($1)",
            t
        )
        .fetch_one(&target)
        .await
        .expect("verify layer");
        assert_eq!(r.rows_legacy, r.rows_new);
        assert_eq!(r.buckets_mismatched, Some(0));
    }

    // Errors show the SQLSTATE, never the server message quoting a value.
    let err = sqlx::query_scalar!("select $1::text::int as \"n!\"", "SENTINEL_7f3a")
        .fetch_one(&target)
        .await
        .expect_err("invalid integer");
    let shown = mapx_importer::Error::Db("probe", err).to_string();
    assert!(shown.contains("22P02"), "{shown}");
    assert!(!shown.contains("SENTINEL"), "{shown}");

    sqlx::query_scalar!("select true as \"ok!\" from importer.disconnect_legacy()")
        .fetch_one(&target)
        .await
        .expect("disconnect bridge");
    let runs = sqlx::query!(
        r#"select count(*) as "n!", count(*) filter (where status = 'ok') as "ok!"
           from importer.import_runs"#
    )
    .fetch_one(&target)
    .await
    .expect("runs");
    assert_eq!((runs.n, runs.ok), (2, 2));
}

#[tokio::test]
async fn imports_light_dump_idempotently() {
    if std::env::var("MAPX_SKIP_FIXTURE").as_deref() == Ok("1")
        && std::env::var("MAPX_REQUIRE_FIXTURE").as_deref() != Ok("1")
    {
        return notice("skipped: MAPX_SKIP_FIXTURE=1 (gate: no data paths changed)");
    }
    let legacy = match legacy_url() {
        Ok(url) => url,
        Err(why) => return skip(why),
    };
    let Ok(legacy_pool) = PgPool::connect(&legacy).await else {
        return skip("legacy database mapx_legacy unreachable");
    };
    let restored =
        sqlx::query_scalar!("select to_regclass('public.mx_views') is not null as \"ok!\"")
            .fetch_one(&legacy_pool)
            .await
            .unwrap_or(false);
    legacy_pool.close().await;
    if !restored {
        return skip("legacy dump not restored (npm run legacy:restore)");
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
        merge_email_collisions: false,
    };
    let first = mapx_importer::run(&opts).await.expect("first import");
    notice(&format!("first run, failures={}", first.failures()));
    assert_eq!(first.exit_code(), 0, "first import:\n{first}");
    let users = first
        .checks
        .iter()
        .find(|c| c.name == "users")
        .expect("users");
    assert_eq!(users.legacy, 91, "fixture users");
    assert_eq!(
        users.target + users.excluded,
        users.legacy,
        "every user has a disposition"
    );
    assert!(first.checks.iter().all(|c| c.unexplained == 0));
    assert!(first.layers.copied_tables > 0);
    assert!(first.fingerprint.contains_key("layers.rows"));

    let second = mapx_importer::run(&opts).await.expect("second import");
    assert_eq!(second.exit_code(), 0, "second import:\n{second}");
    assert_eq!(
        first, second,
        "second run must yield the same state and report"
    );
    notice("second run identical to the first");

    direct_checks(&opts).await;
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
