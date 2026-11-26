// SPDX-License-Identifier: GPL-3.0-or-later
//! Idempotency and integrity: one criterion, [`verify`], decides both whether
//! a stored object can be skipped and whether an upload succeeded, so an
//! object that failed verification is never skipped on a later run.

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
    /// SHA-256 of the object body read back from the store; `None` when not
    /// read (metadata already mismatched) or unreadable.
    pub content_sha256: Option<String>,
}

impl Remote {
    /// Whether size and checksum metadata match, i.e. the body is worth
    /// reading back for the authoritative digest.
    #[must_use]
    pub fn metadata_matches(&self, local: &Digests) -> bool {
        self.size == local.size
            && self.sha256.as_deref() == Some(local.sha256.as_str())
            && self.md5.as_deref() == Some(local.md5.as_str())
    }
}

/// Action for one file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    /// No object at the key.
    Upload,
    /// Object passes [`verify`]: nothing to do.
    Skip,
    /// Object present but fails [`verify`]: overwrite.
    Replace,
}

/// Decide with the same criterion as the post-upload check.
#[must_use]
pub fn decide(local: &Digests, remote: Option<&Remote>) -> Action {
    match remote {
        None => Action::Upload,
        Some(r) if verify(local, r).is_ok() => Action::Skip,
        Some(_) => Action::Replace,
    }
}

/// Why a stored object does not match the local file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mismatch {
    Size,
    Sha256,
    Md5,
    Content,
}

impl Mismatch {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Size => "size",
            Self::Sha256 => "sha256 metadata",
            Self::Md5 => "md5 metadata",
            Self::Content => "read-back content digest",
        }
    }
}

/// Integrity check: size, both metadata digests, and the SHA-256 of the body
/// read back (authoritative). The `ETag` is not required (multipart uploads
/// and server-side encryption change it); see [`etag_differs`].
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
    if remote.content_sha256.as_deref() != Some(local.sha256.as_str()) {
        return Err(Mismatch::Content);
    }
    Ok(())
}

/// Informational: the `ETag` is present and is not the content MD5.
#[must_use]
pub fn etag_differs(local: &Digests, remote: &Remote) -> bool {
    remote
        .e_tag
        .as_deref()
        .is_some_and(|e| !e.trim_matches('"').eq_ignore_ascii_case(&local.md5))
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
            content_sha256: Some(d.sha256.clone()),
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
        let no_md5 = Remote {
            md5: None,
            ..stored(&d)
        };
        assert_eq!(decide(&d, Some(&no_md5)), Action::Replace);
        let bigger = Remote {
            size: 9,
            ..stored(&d)
        };
        assert_eq!(decide(&d, Some(&bigger)), Action::Replace);
    }

    #[test]
    fn object_with_right_metadata_but_wrong_body_is_never_skipped() {
        let d = digest(b"x");
        let corrupt = Remote {
            content_sha256: Some(digest(b"z").sha256),
            ..stored(&d)
        };
        assert!(corrupt.metadata_matches(&d));
        assert_eq!(verify(&d, &corrupt), Err(Mismatch::Content));
        assert_eq!(decide(&d, Some(&corrupt)), Action::Replace);
        let unread = Remote {
            content_sha256: None,
            ..stored(&d)
        };
        assert_eq!(decide(&d, Some(&unread)), Action::Replace);
    }

    #[test]
    fn verify_reports_each_mismatch() {
        let d = digest(b"hello");
        let ok = stored(&d);
        assert_eq!(verify(&d, &ok), Ok(()));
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
    }

    #[test]
    fn etag_is_not_required() {
        let d = digest(b"hello");
        let multipart = Remote {
            e_tag: Some("\"abc-2\"".into()),
            ..stored(&d)
        };
        assert_eq!(verify(&d, &multipart), Ok(()));
        assert!(etag_differs(&d, &multipart));
        assert!(!etag_differs(&d, &stored(&d)));
        let upper = Remote {
            e_tag: Some(d.md5.to_uppercase()),
            ..stored(&d)
        };
        assert!(!etag_differs(&d, &upper));
        assert!(!etag_differs(
            &d,
            &Remote {
                e_tag: None,
                ..stored(&d)
            }
        ));
    }
}
