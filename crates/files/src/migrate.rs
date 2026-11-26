// SPDX-License-Identifier: GPL-3.0-or-later
//! Upload of every scanned file, idempotent and verified.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use crate::checksum::{content_type, digest};
use crate::key::{claimed_md5, legacy_ref, object_key};
use crate::plan::{Action, decide, verify};
use crate::store::Store;

/// Largest file sent in one request (S3 single PUT; legacy files are images).
pub const MAX_FILE_BYTES: u64 = 512 * 1024 * 1024;

/// Counts of one run; no file names.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Stats {
    pub files: usize,
    pub bytes: u64,
    pub uploaded: usize,
    pub replaced: usize,
    pub skipped: usize,
    pub verified: usize,
    pub failed: usize,
    /// Files whose name is an md5 that differs from their content md5.
    pub name_md5_mismatch: usize,
    /// First failure reason, path-free.
    pub first_error: Option<String>,
    /// Legacy references (`<user id>/<md5>`) of files in the legacy layout.
    pub refs: BTreeSet<String>,
    /// Files outside the legacy layout.
    pub nonstandard: usize,
}

impl Stats {
    fn fail(&mut self, why: impl Into<String>) {
        self.failed += 1;
        if self.first_error.is_none() {
            self.first_error = Some(why.into());
        }
    }
}

/// Upload `files` (relative to `root`) under `prefix`. With `dry_run`, only
/// decides what would happen (`uploaded`/`replaced` count planned actions).
pub async fn run(
    store: &Store,
    root: &Path,
    files: &[PathBuf],
    prefix: &str,
    dry_run: bool,
) -> Stats {
    let mut st = Stats {
        files: files.len(),
        ..Stats::default()
    };
    for rel in files {
        match legacy_ref(rel) {
            Some(r) => {
                st.refs.insert(r);
            }
            None => st.nonstandard += 1,
        }
        let key = match object_key(prefix, rel) {
            Ok(k) => k,
            Err(e) => {
                st.fail(format!("key: {e}"));
                continue;
            }
        };
        let size = match std::fs::symlink_metadata(root.join(rel)) {
            Ok(m) => m.len(),
            Err(e) => {
                st.fail(format!("stat: {}", e.kind()));
                continue;
            }
        };
        if size > MAX_FILE_BYTES {
            st.fail("file larger than the single-request limit");
            continue;
        }
        let bytes = match std::fs::read(root.join(rel)) {
            Ok(b) => b,
            Err(e) => {
                st.fail(format!("read: {}", e.kind()));
                continue;
            }
        };
        let d = digest(&bytes);
        st.bytes += d.size;
        if claimed_md5(rel).is_some_and(|m| m != d.md5) {
            st.name_md5_mismatch += 1;
        }
        let remote = match store.head(&key).await {
            Ok(r) => r,
            Err(e) => {
                st.fail(format!("head: {e}"));
                continue;
            }
        };
        let action = decide(&d, remote.as_ref());
        match action {
            Action::Skip => {
                st.skipped += 1;
                continue;
            }
            Action::Upload | Action::Replace if dry_run => {
                if action == Action::Upload {
                    st.uploaded += 1;
                } else {
                    st.replaced += 1;
                }
                continue;
            }
            Action::Upload | Action::Replace => {}
        }
        let ctype = content_type(&bytes);
        if let Err(e) = store.put(&key, &bytes, &d, ctype).await {
            st.fail(format!("put: {e}"));
            continue;
        }
        if action == Action::Upload {
            st.uploaded += 1;
        } else {
            st.replaced += 1;
        }
        match store.head(&key).await {
            Ok(Some(r)) => match verify(&d, &r) {
                Ok(()) => st.verified += 1,
                Err(m) => st.fail(format!("verify: {} mismatch", m.as_str())),
            },
            Ok(None) => st.fail("verify: object missing after upload"),
            Err(e) => st.fail(format!("verify: {e}")),
        }
    }
    st
}
