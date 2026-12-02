// SPDX-License-Identifier: GPL-3.0-or-later
//! Hosted files (docs/hosted.md, D-20): `PMTiles` and COG uploaded to a
//! project, kept in the object store as `sources/<source id>/<sha256>.<ext>`
//! (immutable: a new file is a new key), and read by the map in byte ranges
//! through the API, which checks access first. No store URL is exposed.

pub mod pmtiles;
pub mod range;
mod route;
pub mod store;

pub use route::routes;
pub use store::{Objects, S3Config, StoreError, sha256_file};

/// The key of a hosted file: one per content, under its source.
#[must_use]
pub fn object_key(source_id: &str, sha256: &str, ext: &str) -> String {
    format!("sources/{source_id}/{sha256}.{ext}")
}
