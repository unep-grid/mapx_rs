// SPDX-License-Identifier: GPL-3.0-or-later
//! Mapping of legacy `user_data` paths to S3 object keys (docs/storage.md).
//!
//! Legacy layout: `<legacy user id>/<md5 of content>`, served by the legacy
//! API as `/userdata/<user id>/<md5>`. MapX 2.0 key: `<prefix>/<same path>`.

use std::fmt;
use std::path::{Component, Path};

/// Default key prefix for migrated legacy user files.
pub const DEFAULT_PREFIX: &str = "user-data";

/// Why a local path cannot become an object key.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KeyError {
    /// Empty path or prefix.
    Empty,
    /// `..`, root, or a drive prefix.
    NotRelative,
    /// A component outside `[A-Za-z0-9._-]`, or a hidden/dot component.
    UnsafeComponent,
}

impl fmt::Display for KeyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Empty => "empty path",
            Self::NotRelative => "path is not a plain relative path",
            Self::UnsafeComponent => "path component has unsafe characters",
        })
    }
}

impl std::error::Error for KeyError {}

fn safe_component(s: &str) -> bool {
    !s.is_empty()
        && !s.starts_with('.')
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-' | b'@'))
}

/// Object key for a file at `rel` (relative to the `user_data` root).
///
/// # Errors
/// Returns [`KeyError`] when the prefix or path is empty, not a plain
/// relative path, or holds characters outside `[A-Za-z0-9._-]`.
pub fn object_key(prefix: &str, rel: &Path) -> Result<String, KeyError> {
    let prefix = prefix.trim_matches('/');
    if prefix.is_empty() {
        return Err(KeyError::Empty);
    }
    if !prefix.split('/').all(safe_component) {
        return Err(KeyError::UnsafeComponent);
    }
    let mut key = String::from(prefix);
    let mut parts = 0usize;
    for c in rel.components() {
        match c {
            Component::Normal(os) => {
                let s = os.to_str().ok_or(KeyError::UnsafeComponent)?;
                if !safe_component(s) {
                    return Err(KeyError::UnsafeComponent);
                }
                key.push('/');
                key.push_str(s);
                parts += 1;
            }
            Component::CurDir => {}
            _ => return Err(KeyError::NotRelative),
        }
    }
    if parts == 0 {
        return Err(KeyError::Empty);
    }
    Ok(key)
}

fn is_md5_hex(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Length of the legacy file name at the start of `b`: a content md5
/// (32 lowercase hex), optionally followed by an image variant
/// `@<size>.<ext>` (size 1-8, ext 1-5 lowercase alphanumerics; legacy
/// stores story map images only as `@sm.jpg`, `@md.jpg`, `@lg.jpg`).
/// A malformed variant makes the whole name invalid.
#[must_use]
pub fn legacy_name_len(b: &[u8]) -> Option<usize> {
    let hash = b.get(..32)?;
    if !hash.iter().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f')) {
        return None;
    }
    if b.get(32) != Some(&b'@') {
        return Some(32);
    }
    let lower = |c: &u8| c.is_ascii_lowercase() || c.is_ascii_digit();
    let rest = b.get(33..)?;
    let size = rest.iter().take_while(|c| lower(c)).count();
    if !(1..=8).contains(&size) || rest.get(size) != Some(&b'.') {
        return None;
    }
    let ext = rest
        .get(size + 1..)?
        .iter()
        .take_while(|c| lower(c))
        .count();
    (1..=5).contains(&ext).then_some(32 + 1 + size + 1 + ext)
}

/// Legacy reference `<user id>/<name>` when `rel` follows the legacy layout
/// (`<user id>/<md5>` or `<user id>/<md5>@<size>.<ext>`), the same string
/// the legacy URL `userdata/<user id>/<name>` carries.
#[must_use]
pub fn legacy_ref(rel: &Path) -> Option<String> {
    let mut it = rel.components();
    let (Some(Component::Normal(user)), Some(Component::Normal(hash)), None) =
        (it.next(), it.next(), it.next())
    else {
        return None;
    };
    let (user, hash) = (user.to_str()?, hash.to_str()?);
    let user_ok = !user.is_empty() && user.len() <= 18 && user.bytes().all(|b| b.is_ascii_digit());
    let name_ok = legacy_name_len(hash.as_bytes()) == Some(hash.len());
    (user_ok && name_ok).then(|| format!("{user}/{hash}"))
}

/// The md5 a legacy file name claims (the legacy API named files by content md5).
#[must_use]
pub fn claimed_md5(rel: &Path) -> Option<&str> {
    let name = rel.file_name()?.to_str()?;
    is_md5_hex(name).then_some(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    const H: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn maps_legacy_layout_under_prefix() {
        let rel = Path::new("98").join(H);
        assert_eq!(
            object_key("user-data", &rel),
            Ok(format!("user-data/98/{H}"))
        );
        assert_eq!(
            object_key("/user-data/", &rel),
            Ok(format!("user-data/98/{H}"))
        );
        assert_eq!(
            object_key("a/b", Path::new("1/x.png")),
            Ok("a/b/1/x.png".into())
        );
        assert_eq!(object_key("p", Path::new("./1/x")), Ok("p/1/x".into()));
    }

    #[test]
    fn rejects_unsafe_paths() {
        assert_eq!(
            object_key("p", Path::new("../x")),
            Err(KeyError::NotRelative)
        );
        assert_eq!(
            object_key("p", Path::new("/etc/x")),
            Err(KeyError::NotRelative)
        );
        assert_eq!(object_key("p", Path::new("")), Err(KeyError::Empty));
        assert_eq!(object_key("", Path::new("1/x")), Err(KeyError::Empty));
        assert_eq!(
            object_key("p", Path::new("1/a b")),
            Err(KeyError::UnsafeComponent)
        );
        assert_eq!(
            object_key("p", Path::new("1/.hidden")),
            Err(KeyError::UnsafeComponent)
        );
        assert_eq!(
            object_key("p", Path::new("1/é")),
            Err(KeyError::UnsafeComponent)
        );
        assert_eq!(
            object_key("p q", Path::new("1/x")),
            Err(KeyError::UnsafeComponent)
        );
    }

    #[test]
    fn extracts_legacy_reference() {
        assert_eq!(
            legacy_ref(&Path::new("98").join(H)),
            Some(format!("98/{H}"))
        );
        assert_eq!(legacy_ref(Path::new("98/abc")), None);
        assert_eq!(legacy_ref(&Path::new("x").join(H)), None);
        assert_eq!(legacy_ref(&Path::new("1").join(H).join("y")), None);
        assert_eq!(legacy_ref(&Path::new("1").join(H.to_uppercase())), None);
    }

    #[test]
    fn image_variants_follow_the_legacy_layout() {
        let v = format!("{H}@md.jpg");
        assert_eq!(
            legacy_ref(&Path::new("91").join(&v)),
            Some(format!("91/{v}"))
        );
        assert_eq!(
            object_key("user-data", &Path::new("91").join(&v)),
            Ok(format!("user-data/91/{v}"))
        );
        assert_eq!(claimed_md5(&Path::new("91").join(&v)), None);
        for bad in [
            "@",
            "@md",
            "@md.",
            "@MD.jpg",
            "@md.jpg.x",
            "@toolongsz.jpg",
            "@md.toolong",
        ] {
            assert_eq!(
                legacy_ref(&Path::new("91").join(format!("{H}{bad}"))),
                None,
                "{bad}"
            );
        }
        assert_eq!(
            legacy_name_len(format!("{H}@lg.jpg 1200w").as_bytes()),
            Some(39)
        );
        assert_eq!(legacy_name_len(H.as_bytes()), Some(32));
    }

    #[test]
    fn claimed_md5_is_the_file_name() {
        assert_eq!(claimed_md5(&Path::new("1").join(H)), Some(H));
        assert_eq!(claimed_md5(Path::new("1/photo.png")), None);
    }
}
