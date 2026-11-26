// SPDX-License-Identifier: GPL-3.0-or-later
//! Upload of every scanned file, idempotent and verified.

use std::collections::BTreeSet;
use std::fmt;
use std::fs::File;
use std::path::{Path, PathBuf};

use crate::checksum::{Digests, content_type, read_bounded};
use crate::key::{claimed_md5, legacy_ref, object_key};
use crate::plan::{Action, decide, etag_differs, verify};
use crate::store::Store;

/// Largest file accepted: files are read whole into memory and sent in one
/// request (S3 single PUT; legacy files are images of a few MB).
pub const MAX_FILE_BYTES: u64 = 512 * 1024 * 1024;

/// Counts of one run. `Debug` and [`Stats::summary`] print counts and the
/// path-free first error only, never references or file names.
#[derive(Clone, Default, PartialEq, Eq)]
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
    /// Verified objects whose `ETag` is not the content MD5 (informational).
    pub etag_notes: usize,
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

    /// One line of counts, safe to print.
    #[must_use]
    pub fn summary(&self) -> String {
        format!(
            "files={} bytes={} uploaded={} replaced={} skipped={} verified={} failed={} \
             name_md5_mismatch={} etag_notes={} nonstandard={} refs={} first_error={}",
            self.files,
            self.bytes,
            self.uploaded,
            self.replaced,
            self.skipped,
            self.verified,
            self.failed,
            self.name_md5_mismatch,
            self.etag_notes,
            self.nonstandard,
            self.refs.len(),
            self.first_error.as_deref().unwrap_or("none"),
        )
    }
}

impl fmt::Debug for Stats {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Stats({})", self.summary())
    }
}

/// Open `root/rel` as a regular file (not a symlink) and read it bounded.
fn read_file(root: &Path, rel: &Path) -> Result<(Vec<u8>, Digests), String> {
    let path = root.join(rel);
    let meta = std::fs::symlink_metadata(&path).map_err(|e| format!("stat: {}", e.kind()))?;
    if !meta.file_type().is_file() {
        return Err("not a regular file".into());
    }
    let mut file = File::open(&path).map_err(|e| format!("open: {}", e.kind()))?;
    read_bounded(&mut file, MAX_FILE_BYTES).map_err(|e| format!("read: {}", e.kind()))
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
        let (bytes, d) = match read_file(root, rel) {
            Ok(x) => x,
            Err(e) => {
                st.fail(e);
                continue;
            }
        };
        st.bytes += d.size;
        if claimed_md5(rel).is_some_and(|m| m != d.md5) {
            st.name_md5_mismatch += 1;
        }
        let remote = match store.inspect(&key, &d).await {
            Ok(r) => r,
            Err(e) => {
                st.fail(format!("inspect: {e}"));
                continue;
            }
        };
        let action = decide(&d, remote.as_ref());
        match action {
            Action::Skip => {
                st.skipped += 1;
                continue;
            }
            Action::Upload => st.uploaded += 1,
            Action::Replace => st.replaced += 1,
        }
        if dry_run {
            continue;
        }
        if let Err(e) = store.put(&key, &bytes, &d, content_type(&bytes)).await {
            st.fail(format!("put: {e}"));
            continue;
        }
        match store.inspect(&key, &d).await {
            Ok(Some(r)) => match verify(&d, &r) {
                Ok(()) => {
                    st.verified += 1;
                    if etag_differs(&d, &r) {
                        st.etag_notes += 1;
                    }
                }
                Err(m) => st.fail(format!("verify: {} mismatch", m.as_str())),
            },
            Ok(None) => st.fail("verify: object missing after upload"),
            Err(e) => st.fail(format!("verify: {e}")),
        }
    }
    st
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn debug_and_summary_never_print_references() {
        let secret = "4242/0123456789abcdef0123456789abcdef";
        let mut st = Stats {
            files: 1,
            ..Stats::default()
        };
        st.refs.insert(secret.to_owned());
        st.fail("put: http 500");
        for out in [format!("{st:?}"), st.summary()] {
            assert!(!out.contains("4242"), "{}", out.len());
            assert!(!out.contains("0123456789abcdef"), "{}", out.len());
            assert!(out.contains("refs=1"));
            assert!(out.contains("failed=1"));
            assert!(out.contains("first_error=put: http 500"));
        }
    }
}
