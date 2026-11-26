// SPDX-License-Identifier: GPL-3.0-or-later
//! Database schema of MapX 2.0: the sqlx migrations in `migrations/`.

use sqlx::migrate::Migrator;

/// Migrator of the MapX 2.0 schema (`migrations/` at the workspace root).
///
/// Migrations owned by other tools (the importer's legacy bridge) share the
/// `_sqlx_migrations` table, so versions this migrator does not know are
/// ignored instead of failing the run.
#[must_use]
pub fn migrator() -> Migrator {
    let mut migrator = sqlx::migrate!("../../migrations");
    migrator.set_ignore_missing(true);
    migrator
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_are_embedded_in_order() {
        let migrator = migrator();
        let versions: Vec<i64> = migrator.iter().map(|m| m.version).collect();
        assert!(!versions.is_empty());
        assert!(versions.windows(2).all(|w| w[0] < w[1]));
    }
}
