// SPDX-License-Identifier: GPL-3.0-or-later
//! `mapx-files`: copy legacy `user_data` to S3 and report how the files link
//! to legacy records. Prints summary lines only (counts, never file names)
//! and ends with `files exit=<code>`: 0 ok, 1 failures, 2 usage or setup.

use std::path::PathBuf;
use std::process::ExitCode;

use clap::Parser;
use mapx_files::key::DEFAULT_PREFIX;
use mapx_files::store::{Bucket, S3Config, Store};
use mapx_files::{db, link, migrate, scan};

#[derive(Debug, Parser)]
#[command(
    version,
    about = "Copy legacy MapX user_data to S3 and report links",
    after_help = "Secrets come from the environment only: MAPX_S3_SECRET_KEY (required),\nMAPX_LEGACY_DATABASE_URL (optional, link report; password via PGPASSWORD)."
)]
struct Args {
    /// Legacy `user_data` directory (`<user id>/<md5>` files).
    #[arg(long, env = "MAPX_USER_DATA")]
    dir: PathBuf,
    /// S3 endpoint, e.g. <http://127.0.0.1:8333>.
    #[arg(long, env = "MAPX_S3_ENDPOINT")]
    endpoint: String,
    #[arg(long, env = "MAPX_S3_ACCESS_KEY", hide_env_values = true)]
    access_key: String,
    #[arg(long, env = "MAPX_S3_BUCKET", default_value = "mapx")]
    bucket: String,
    #[arg(long, env = "MAPX_S3_REGION", default_value = "us-east-1")]
    region: String,
    /// Key prefix of migrated files.
    #[arg(long, default_value = DEFAULT_PREFIX)]
    prefix: String,
    /// Decide and count only; write nothing.
    #[arg(long)]
    dry_run: bool,
}

/// Non-empty environment variable.
fn env_value(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.is_empty())
}

fn finish(code: u8) -> ExitCode {
    println!("files exit={code}");
    ExitCode::from(code)
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let args = match Args::try_parse() {
        Ok(a) => a,
        Err(e) if !e.use_stderr() => {
            print!("{e}");
            return ExitCode::SUCCESS;
        }
        Err(e) => {
            println!("FAIL usage: {}", e.kind());
            return finish(2);
        }
    };
    let Some(secret_key) = env_value("MAPX_S3_SECRET_KEY") else {
        println!("FAIL MAPX_S3_SECRET_KEY not set");
        return finish(2);
    };
    let database_url = env_value("MAPX_LEGACY_DATABASE_URL");
    let dir = match scan::resolve_root(&args.dir) {
        Ok(d) => d,
        Err(e) => {
            println!("FAIL user_data directory unreadable: {}", e.kind());
            return finish(2);
        }
    };
    let files = match scan::scan(&dir) {
        Ok(s) => s,
        Err(e) => {
            println!("FAIL user_data directory unreadable: {}", e.kind());
            return finish(2);
        }
    };
    let cfg = S3Config {
        endpoint: args.endpoint.clone(),
        region: args.region.clone(),
        bucket: args.bucket.clone(),
        access_key: args.access_key.clone(),
        secret_key,
    };
    let store = match Store::new(&cfg) {
        Ok(s) => s,
        Err(e) => {
            println!("FAIL {e}");
            return finish(2);
        }
    };
    if args.dry_run {
        println!("bucket {} (dry run, not created)", args.bucket);
    } else {
        match store.ensure_bucket().await {
            Ok(Bucket::Created) => println!("bucket {} created", args.bucket),
            Ok(Bucket::Existing) => println!("bucket {} exists", args.bucket),
            Err(e) => {
                println!("FAIL {e}");
                return finish(2);
            }
        }
    }
    let st = migrate::run(&store, &dir, &files.files, &args.prefix, args.dry_run).await;
    println!(
        "scan files={} bytes={} skipped_special={} nonstandard={} name_md5_mismatch={}",
        st.files, st.bytes, files.skipped, st.nonstandard, st.name_md5_mismatch
    );
    println!(
        "upload{} uploaded={} replaced={} skipped={} verified={} failed={} etag_notes={}",
        if args.dry_run { " (dry run)" } else { "" },
        st.uploaded,
        st.replaced,
        st.skipped,
        st.verified,
        st.failed,
        st.etag_notes
    );
    let mut code = 0;
    if let Some(why) = &st.first_error {
        println!("FAIL first error: {why}");
        code = 1;
    }
    match &database_url {
        None => println!("link skipped (no legacy database url)"),
        Some(url) => match db::references(url).await {
            Ok(refs) => {
                let r = link::report(&st.refs, st.nonstandard, &refs.current, &refs.history);
                println!(
                    "link linked={} history_only={} orphans={} nonstandard={} references={} dangling={}",
                    r.linked, r.history_only, r.orphans, r.nonstandard, r.references, r.dangling
                );
            }
            Err(e) => {
                println!("FAIL link: {e}");
                code = 1;
            }
        },
    }
    finish(code)
}
