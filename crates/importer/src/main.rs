// SPDX-License-Identifier: GPL-3.0-or-later
//! `mapx-importer`: import a legacy MapX database into the MapX 2.0 schema.
//!
//! Prints the validation report (counts and checksum verdicts only) and ends
//! with `import exit=<code>`: 0 all counts and checksums match, 1 validation
//! failures, 2 configuration or database error.

use std::process::ExitCode;

use clap::Parser;
use mapx_importer::{DbUrl, Options};

/// Import a legacy MapX database into the MapX 2.0 schema.
///
/// Pass database URLs through the environment rather than the command line,
/// where other local users could read them.
#[derive(Debug, Parser)]
#[command(name = "mapx-importer", version = mapx_core::VERSION, about)]
struct Cli {
    /// Legacy database URL (read-only), e.g. `postgres://user:pw@host:5460/mapx_legacy`.
    #[arg(long, env = "MAPX_LEGACY_DATABASE_URL", hide_env_values = true)]
    legacy_url: String,
    /// Target database URL (MapX 2.0 schema, migrated by the importer).
    #[arg(long, env = "MAPX_DATABASE_URL", hide_env_values = true)]
    target_url: String,
    /// Legacy host as seen from the target server (`postgres_fdw`). Default:
    /// local socket when both URLs share host and port, else the legacy host.
    #[arg(long)]
    legacy_fdw_host: Option<String>,
    /// Legacy port as seen from the target server (`postgres_fdw`).
    #[arg(long)]
    legacy_fdw_port: Option<u16>,
    /// Skip the per-row checksums of data layers (row counts still compared).
    #[arg(long)]
    no_layer_checksums: bool,
    /// Merge accounts whose emails collide case-insensitively into the lowest
    /// id (memberships, grants and authorship remapped). Default: refuse.
    #[arg(long)]
    merge_email_collisions: bool,
}

fn options(cli: Cli) -> Result<Options, mapx_importer::Error> {
    Ok(Options {
        legacy: DbUrl::parse(&cli.legacy_url)?,
        target: DbUrl::parse(&cli.target_url)?,
        fdw_host: cli.legacy_fdw_host,
        fdw_port: cli.legacy_fdw_port,
        layer_checksums: !cli.no_layer_checksums,
        merge_email_collisions: cli.merge_email_collisions,
    })
}

#[tokio::main]
async fn main() -> ExitCode {
    let cli = Cli::parse();
    let code = match options(cli) {
        Ok(opts) => match mapx_importer::run(&opts).await {
            Ok(report) => {
                println!("{report}");
                report.exit_code()
            }
            Err(e) => {
                println!("error: {e}");
                2
            }
        },
        Err(e) => {
            println!("error: {e}");
            2
        }
    };
    println!("import exit={code}");
    ExitCode::from(u8::try_from(code).unwrap_or(2))
}

#[cfg(test)]
mod tests {
    use super::*;
    use clap::CommandFactory;

    #[test]
    fn cli_definition_is_valid() {
        Cli::command().debug_assert();
    }

    #[test]
    fn options_reject_bad_urls() {
        let cli = Cli::parse_from([
            "mapx-importer",
            "--legacy-url",
            "postgres://h/l",
            "--target-url",
            "nope",
        ]);
        assert!(options(cli).is_err());
    }
}
