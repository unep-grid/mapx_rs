// SPDX-License-Identifier: GPL-3.0-or-later
//! Integration against a live S3 endpoint (`SeaweedFS` in the dev stack).
//! Skipped, with the reason printed, only when `MAPX_S3_ENDPOINT`,
//! `MAPX_S3_ACCESS_KEY` and `MAPX_S3_SECRET_KEY` are all unset (the gate runs
//! without them). A partial configuration or a setup error fails the test.
//! Assertion messages print counts only (`Stats` debug), never references.

use std::path::PathBuf;

use mapx_files::checksum::digest;
use mapx_files::key::object_key;
use mapx_files::migrate::{self, Stats};
use mapx_files::scan::scan;
use mapx_files::store::{S3Config, Store};
use mapx_files::testdir::TestDir;

type TestResult = Result<(), Box<dyn std::error::Error>>;

const VARS: [&str; 3] = [
    "MAPX_S3_ENDPOINT",
    "MAPX_S3_ACCESS_KEY",
    "MAPX_S3_SECRET_KEY",
];

/// `Ok(None)` when no S3 variable is set; an error when only some are.
fn config(bucket: &str) -> Result<Option<S3Config>, String> {
    let vals: Vec<Option<String>> = VARS
        .iter()
        .map(|k| std::env::var(k).ok().filter(|v| !v.is_empty()))
        .collect();
    match vals.as_slice() {
        [None, None, None] => {
            eprintln!("skip: {} not set", VARS.join(" / "));
            Ok(None)
        }
        [Some(endpoint), Some(access_key), Some(secret_key)] => Ok(Some(S3Config {
            endpoint: endpoint.clone(),
            region: "us-east-1".into(),
            bucket: bucket.into(),
            access_key: access_key.clone(),
            secret_key: secret_key.clone(),
        })),
        _ => Err(format!(
            "partial S3 configuration: set all of {}",
            VARS.join(", ")
        )),
    }
}

fn counts(s: &Stats) -> (usize, usize, usize, usize) {
    (s.uploaded, s.replaced, s.skipped, s.failed)
}

#[tokio::test]
async fn upload_is_verified_and_idempotent() -> TestResult {
    let Some(cfg) = config("mapx-test")? else {
        return Ok(());
    };
    let store = Store::new(&cfg)?;
    store.ensure_bucket().await?;
    let dir = TestDir::new("s3")?;
    let jpeg = [0xFF_u8, 0xD8, 0xFF, 0xE0, 1, 2, 3];
    let hash = digest(&jpeg).md5;
    dir.write(&format!("7/{hash}"), &jpeg)?;
    dir.write("7/0123456789abcdef0123456789abcdef", b"name is not the md5")?;
    dir.write("7/extra/notes.txt", b"nonstandard layout")?;
    let prefix = format!(
        "test-{}-{}",
        std::process::id(),
        hash.get(..8).unwrap_or("x")
    );
    let files = scan(dir.path())?.files;

    let first = migrate::run(&store, dir.path(), &files, &prefix, false).await;
    assert_eq!(
        (first.uploaded, first.verified, first.failed),
        (3, 3, 0),
        "{first:?}"
    );
    assert_eq!(
        (first.nonstandard, first.name_md5_mismatch, first.refs.len()),
        (1, 1, 2),
        "{first:?}"
    );

    let second = migrate::run(&store, dir.path(), &files, &prefix, false).await;
    assert_eq!(counts(&second), (0, 0, 3, 0), "{second:?}");

    dir.write("7/extra/notes.txt", b"changed")?;
    let dry = migrate::run(&store, dir.path(), &files, &prefix, true).await;
    assert_eq!(counts(&dry), (0, 1, 2, 0), "{dry:?}");
    let third = migrate::run(&store, dir.path(), &files, &prefix, false).await;
    assert_eq!(counts(&third), (0, 1, 2, 0), "{third:?}");
    assert_eq!(third.verified, 1, "{third:?}");

    for rel in &files {
        store.delete(&object_key(&prefix, rel)?).await?;
    }
    Ok(())
}

/// Regression: an object whose metadata is right but whose body is not (as
/// after a failed verification) is replaced on the next run, never skipped,
/// and a third run skips it.
#[tokio::test]
async fn object_failing_verification_is_never_skipped() -> TestResult {
    let Some(cfg) = config("mapx-test")? else {
        return Ok(());
    };
    let store = Store::new(&cfg)?;
    store.ensure_bucket().await?;
    let dir = TestDir::new("s3-corrupt")?;
    let good = b"\x89PNG\r\n\x1a\n good body";
    let d = digest(good);
    let rel = format!("8/{}", d.md5);
    dir.write(&rel, good)?;
    let prefix = format!(
        "test-corrupt-{}-{}",
        std::process::id(),
        d.md5.get(..8).unwrap_or("x")
    );
    let key = object_key(&prefix, &PathBuf::from(&rel))?;
    // Same size and the good file's metadata, wrong body.
    let bad = b"\x89PNG\r\n\x1a\n evil body";
    assert_eq!(bad.len(), good.len());
    store.put(&key, bad, &d, "image/png").await?;

    let files = scan(dir.path())?.files;
    let run1 = migrate::run(&store, dir.path(), &files, &prefix, false).await;
    assert_eq!(counts(&run1), (0, 1, 0, 0), "{run1:?}");
    assert_eq!(run1.verified, 1, "{run1:?}");
    let run2 = migrate::run(&store, dir.path(), &files, &prefix, false).await;
    assert_eq!(counts(&run2), (0, 0, 1, 0), "{run2:?}");

    store.delete(&key).await?;
    Ok(())
}

/// Dry run over the real legacy files when `MAPX_USER_DATA` points at them.
/// Read-only: no bucket creation, no upload.
#[tokio::test]
async fn real_user_data_dry_run() -> TestResult {
    let Some(dir) = std::env::var_os("MAPX_USER_DATA").map(PathBuf::from) else {
        eprintln!("skip: MAPX_USER_DATA not set");
        return Ok(());
    };
    let Some(cfg) = config("mapx")? else {
        return Ok(());
    };
    let store = Store::new(&cfg)?;
    let files = scan(&dir)?.files;
    let st = migrate::run(&store, &dir, &files, "user-data", true).await;
    assert!(st.files > 0, "{st:?}");
    assert_eq!((st.failed, st.name_md5_mismatch), (0, 0), "{st:?}");
    Ok(())
}
