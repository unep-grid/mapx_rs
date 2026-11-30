// SPDX-License-Identifier: GPL-3.0-or-later
//! The round trip of the fixture views (docs/views.md, "Editing a view"):
//! every view of the legacy light dump, as the importer left it in
//! `mapx_import_test` (`crates/importer/tests/light_dump.rs`), opened in the
//! editor and its General part saved back unchanged, is the stored document
//! again, byte for byte; a view without an English title is refused
//! (`title_required`, as legacy), and only those. The other sections are
//! sent only when they change, so they never touch an unchanged view.
//!
//! Skips (and says why) when the imported fixture is not there, unless
//! `MAPX_REQUIRE_FIXTURE=1` (the gate, when data paths changed); skips
//! outright with `MAPX_SKIP_FIXTURE=1`.

use std::io::Write as _;

use mapx_api::view_edit::general_round_trip;
use sqlx::PgPool;

const TEST_DB: &str = "mapx_import_test";

fn skip(why: &str) {
    assert!(
        std::env::var("MAPX_REQUIRE_FIXTURE").as_deref() != Ok("1"),
        "MAPX_REQUIRE_FIXTURE=1 but {why}"
    );
    let _ = writeln!(std::io::stderr(), "view_roundtrip: skipped: {why}");
}

/// The imported fixture, on the server of `DATABASE_URL`.
async fn fixture() -> Option<PgPool> {
    let url = std::env::var("DATABASE_URL").ok()?;
    let mut url = url::Url::parse(&url).ok()?;
    url.set_path(&format!("/{TEST_DB}"));
    PgPool::connect(url.as_str()).await.ok()
}

#[tokio::test]
async fn every_fixture_view_saves_back_unchanged() {
    if std::env::var("MAPX_SKIP_FIXTURE").as_deref() == Ok("1") {
        return;
    }
    let Some(db) = fixture().await else {
        return skip("no mapx_import_test database (run the importer fixture test)");
    };
    let rows = sqlx::query!(
        r#"select view_id as "id!", data as "data!", readers::text[] as "readers!",
                  editor_groups::text[] as "editor_groups!"
           from views_current order by view_id"#
    )
    .fetch_all(&db)
    .await
    .expect("views");
    if rows.is_empty() {
        return skip("mapx_import_test holds no view");
    }
    let mut refused = 0;
    let mut changed: Vec<String> = Vec::new();
    for r in &rows {
        let english = r.data["title"]["en"]
            .as_str()
            .is_some_and(|t| !t.trim().is_empty());
        match general_round_trip(&r.data, &r.readers, &r.editor_groups) {
            Ok(saved) if saved == r.data => {}
            Ok(saved) => {
                let keys: Vec<&String> = saved
                    .as_object()
                    .into_iter()
                    .flatten()
                    .filter(|(k, v)| r.data.get(k.as_str()) != Some(*v))
                    .map(|(k, _)| k)
                    .collect();
                changed.push(format!("{} {keys:?}", r.id));
            }
            Err("title_required") if !english => refused += 1,
            Err(code) => changed.push(format!("{} ({code})", r.id)),
        }
    }
    let _ = writeln!(
        std::io::stderr(),
        "view_roundtrip: {} views, {} unchanged, {refused} without an English title",
        rows.len(),
        rows.len() - refused - changed.len(),
    );
    assert!(
        changed.is_empty(),
        "{} views change or are refused on an unchanged save: {:?}",
        changed.len(),
        &changed[..changed.len().min(10)]
    );
}
