// SPDX-License-Identifier: GPL-3.0-or-later
//! Integration against a live S3 endpoint (`SeaweedFS` in the dev stack).
//! Skipped, with the reason printed, when `MAPX_S3_ENDPOINT`,
//! `MAPX_S3_ACCESS_KEY` or `MAPX_S3_SECRET_KEY` is unset (`npm run legacy:files`
//! sets them from the running stack; the gate runs without them).

use std::path::PathBuf;

use mapx_files::checksum::digest;
use mapx_files::key::object_key;
use mapx_files::migrate::{self, Stats};
use mapx_files::scan::scan;
use mapx_files::store::{S3Config, Store};
use mapx_files::testdir::TestDir;

fn config(bucket: &str) -> Option<S3Config> {
    let var = |k: &str| std::env::var(k).ok().filter(|v| !v.is_empty());
    let (Some(endpoint), Some(access_key), Some(secret_key)) = (
        var("MAPX_S3_ENDPOINT"),
        var("MAPX_S3_ACCESS_KEY"),
        var("MAPX_S3_SECRET_KEY"),
    ) else {
        eprintln!("skip: MAPX_S3_ENDPOINT / MAPX_S3_ACCESS_KEY / MAPX_S3_SECRET_KEY not set");
        return None;
    };
    Some(S3Config {
        endpoint,
        region: "us-east-1".into(),
        bucket: bucket.into(),
        access_key,
        secret_key,
    })
}

async fn store_or_skip(bucket: &str) -> Option<Store> {
    let store = Store::new(&config(bucket)?).ok()?;
    if let Err(e) = store.ensure_bucket().await {
        eprintln!("skip: S3 endpoint not usable ({e})");
        return None;
    }
    Some(store)
}

#[tokio::test]
async fn upload_is_verified_and_idempotent() -> Result<(), Box<dyn std::error::Error>> {
    let Some(store) = store_or_skip("mapx-test").await else {
        return Ok(());
    };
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
        (1, 1, 2)
    );

    let second = migrate::run(&store, dir.path(), &files, &prefix, false).await;
    assert_eq!(counts(&second), (0, 0, 3, 0), "{second:?}");

    dir.write("7/extra/notes.txt", b"changed")?;
    let dry = migrate::run(&store, dir.path(), &files, &prefix, true).await;
    assert_eq!(counts(&dry), (0, 1, 2, 0), "{dry:?}");
    let third = migrate::run(&store, dir.path(), &files, &prefix, false).await;
    assert_eq!(counts(&third), (0, 1, 2, 0), "{third:?}");
    assert_eq!(third.verified, 1);

    let remote = store
        .head(&object_key(&prefix, &PathBuf::from("7").join(&hash))?)
        .await?;
    let remote = remote.ok_or("object missing")?;
    assert_eq!(
        remote.sha256.as_deref(),
        Some(digest(&jpeg).sha256.as_str())
    );

    for rel in &files {
        store.delete(&object_key(&prefix, rel)?).await?;
    }
    Ok(())
}

fn counts(s: &Stats) -> (usize, usize, usize, usize) {
    (s.uploaded, s.replaced, s.skipped, s.failed)
}

/// Dry run over the real legacy files when `MAPX_USER_DATA` points at them.
#[tokio::test]
async fn real_user_data_dry_run() -> Result<(), Box<dyn std::error::Error>> {
    let Some(dir) = std::env::var_os("MAPX_USER_DATA").map(PathBuf::from) else {
        eprintln!("skip: MAPX_USER_DATA not set");
        return Ok(());
    };
    if !dir.is_dir() {
        eprintln!("skip: MAPX_USER_DATA is not a directory");
        return Ok(());
    }
    let Some(store) = store_or_skip("mapx").await else {
        return Ok(());
    };
    let files = scan(&dir)?.files;
    let st = migrate::run(&store, &dir, &files, "user-data", true).await;
    assert!(st.files > 0);
    assert_eq!(st.failed, 0, "{st:?}");
    assert_eq!(st.name_md5_mismatch, 0);
    Ok(())
}
