// SPDX-License-Identifier: GPL-3.0-or-later
//! Shared domain types and logic for MapX 2.0.

pub mod db;

/// Crate version, shared by the API and the importer.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// Product name and version, e.g. `MapX 0.1.0`.
#[must_use]
pub fn product() -> String {
    format!("MapX {VERSION}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn product_has_name_and_version() {
        assert_eq!(product(), format!("MapX {}", env!("CARGO_PKG_VERSION")));
    }
}
