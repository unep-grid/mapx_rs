// SPDX-License-Identifier: GPL-3.0-or-later
//! Idempotency: what to do with a file given what the store already holds,
//! and whether a stored object matches the local file.

use crate::checksum::Digests;

/// Object metadata key holding the SHA-256 of the content (`x-amz-meta-sha256`).
pub const META_SHA256: &str = "sha256";
/// Object metadata key holding the MD5 of the content (`x-amz-meta-md5`).
pub const META_MD5: &str = "md5";

/// What the store reports about an existing object.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Remote {
    pub size: u64,
    pub e_tag: Option<String>,
    pub sha256: Option<String>,
    pub md5: Option<String>,
}

/// Action for one file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    /// No object at the key.
    Upload,
    /// Object present with the same size and SHA-256: nothing to do.
    Skip,
    /// Object present but different or without checksum: overwrite.
    Replace,
}

/// Decide from key presence, size and stored SHA-256.
#[must_use]
pub fn decide(local: &Digests, remote: Option<&Remote>) -> Action {
    match remote {
        None => Action::Upload,
        Some(r) if r.size == local.size && r.sha256.as_deref() == Some(local.sha256.as_str()) => {
            Action::Skip
        }
        Some(_) => Action::Replace,
    }
}

/// Why a stored object does not match the local file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mismatch {
    Size,
    Sha256,
    Md5,
    ETag,
}

impl Mismatch {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Size => "size",
            Self::Sha256 => "sha256 metadata",
            Self::Md5 => "md5 metadata",
            Self::ETag => "etag",
        }
    }
}

/// Check an object read back after upload. The `ETag` of a single-part
/// upload is the MD5 of the content, so it proves what the server stored;
/// the metadata proves the stored checksums travel with the object.
///
/// # Errors
/// Returns the first [`Mismatch`] found.
pub fn verify(local: &Digests, remote: &Remote) -> Result<(), Mismatch> {
    if remote.size != local.size {
        return Err(Mismatch::Size);
    }
    if remote.sha256.as_deref() != Some(local.sha256.as_str()) {
        return Err(Mismatch::Sha256);
    }
    if remote.md5.as_deref() != Some(local.md5.as_str()) {
        return Err(Mismatch::Md5);
    }
    let etag = remote
        .e_tag
        .as_deref()
        .map(|e| e.trim_matches('"').to_ascii_lowercase());
    if etag.as_deref() != Some(local.md5.as_str()) {
        return Err(Mismatch::ETag);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::checksum::digest;

    fn stored(d: &Digests) -> Remote {
        Remote {
            size: d.size,
            e_tag: Some(format!("\"{}\"", d.md5)),
            sha256: Some(d.sha256.clone()),
            md5: Some(d.md5.clone()),
        }
    }

    #[test]
    fn missing_object_is_uploaded() {
        assert_eq!(decide(&digest(b"x"), None), Action::Upload);
    }

    #[test]
    fn identical_object_is_skipped() {
        let d = digest(b"x");
        assert_eq!(decide(&d, Some(&stored(&d))), Action::Skip);
    }

    #[test]
    fn different_or_unchecked_object_is_replaced() {
        let d = digest(b"x");
        let other = stored(&digest(b"y"));
        assert_eq!(decide(&d, Some(&other)), Action::Replace);
        let no_meta = Remote {
            sha256: None,
            ..stored(&d)
        };
        assert_eq!(decide(&d, Some(&no_meta)), Action::Replace);
        let bigger = Remote {
            size: 9,
            ..stored(&d)
        };
        assert_eq!(decide(&d, Some(&bigger)), Action::Replace);
    }

    #[test]
    fn verify_accepts_matching_object() {
        let d = digest(b"hello");
        assert_eq!(verify(&d, &stored(&d)), Ok(()));
        let upper = Remote {
            e_tag: Some(d.md5.to_uppercase()),
            ..stored(&d)
        };
        assert_eq!(verify(&d, &upper), Ok(()));
    }

    #[test]
    fn verify_reports_each_mismatch() {
        let d = digest(b"hello");
        let ok = stored(&d);
        assert_eq!(
            verify(
                &d,
                &Remote {
                    size: 1,
                    ..ok.clone()
                }
            ),
            Err(Mismatch::Size)
        );
        assert_eq!(
            verify(
                &d,
                &Remote {
                    sha256: None,
                    ..ok.clone()
                }
            ),
            Err(Mismatch::Sha256)
        );
        assert_eq!(
            verify(
                &d,
                &Remote {
                    md5: Some("0".into()),
                    ..ok.clone()
                }
            ),
            Err(Mismatch::Md5)
        );
        assert_eq!(
            verify(
                &d,
                &Remote {
                    e_tag: Some("\"abc-2\"".into()),
                    ..ok
                }
            ),
            Err(Mismatch::ETag)
        );
    }
}
