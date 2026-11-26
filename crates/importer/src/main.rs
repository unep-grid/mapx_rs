// SPDX-License-Identifier: GPL-3.0-or-later
//! Importer of legacy MapX databases into the MapX 2.0 schema.

use clap::Parser;

/// Import a legacy MapX database into the MapX 2.0 schema.
#[derive(Debug, Parser)]
#[command(name = "mapx-importer", version = mapx_core::VERSION, about)]
struct Cli {}

fn main() {
    let _cli = Cli::parse();
    println!("{}: importer not implemented yet", mapx_core::product());
}

#[cfg(test)]
mod tests {
    use super::*;
    use clap::CommandFactory;

    #[test]
    fn cli_definition_is_valid() {
        Cli::command().debug_assert();
    }
}
