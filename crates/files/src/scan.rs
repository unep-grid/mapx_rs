// SPDX-License-Identifier: GPL-3.0-or-later
//! Walk of the legacy `user_data` directory.

use std::io;
use std::path::{Path, PathBuf};

/// Result of a directory walk, sorted by relative path.
#[derive(Debug, Default)]
pub struct Scan {
    /// Paths of regular files, relative to the root.
    pub files: Vec<PathBuf>,
    /// Symlinks and special files, never followed nor uploaded.
    pub skipped: usize,
}

/// Resolve the directory given by the operator (it may be a symlink, e.g. to
/// an exported copy) to its canonical path, once, before the walk. Links
/// below the root are still never followed (`scan`).
///
/// # Errors
/// Returns an error when the path does not exist or is not a directory.
pub fn resolve_root(dir: &Path) -> io::Result<PathBuf> {
    let root = std::fs::canonicalize(dir)?;
    if !std::fs::metadata(&root)?.is_dir() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "user_data path is not a directory",
        ));
    }
    Ok(root)
}

/// Walk `root` recursively without following symlinks: a symlink root is
/// refused, symlinks and special files below it are counted and skipped.
/// Assumes a trusted source with no concurrent writer (docs/storage.md).
///
/// # Errors
/// Returns an error when `root` is a symlink or not a directory, or the
/// first I/O error met while reading a directory.
pub fn scan(root: &Path) -> io::Result<Scan> {
    let meta = std::fs::symlink_metadata(root)?;
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "root must be a real directory, not a symlink",
        ));
    }
    let mut out = Scan::default();
    let mut stack = vec![PathBuf::new()];
    while let Some(rel) = stack.pop() {
        for entry in std::fs::read_dir(root.join(&rel))? {
            let entry = entry?;
            let child = rel.join(entry.file_name());
            let kind = std::fs::symlink_metadata(root.join(&child))?.file_type();
            let hidden = entry.file_name().as_encoded_bytes().first() == Some(&b'.');
            if hidden {
                // Desktop artefacts (.DS_Store…): never user files.
                out.skipped += 1;
            } else if kind.is_dir() {
                stack.push(child);
            } else if kind.is_file() {
                out.files.push(child);
            } else {
                out.skipped += 1;
            }
        }
    }
    out.files.sort();
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testdir::TestDir;

    #[test]
    fn lists_nested_files_sorted() -> io::Result<()> {
        let dir = TestDir::new("scan")?;
        dir.write("2/b", b"b")?;
        dir.write("1/a", b"a")?;
        dir.write("1/x/c", b"c")?;
        let s = scan(dir.path())?;
        let want: Vec<PathBuf> = ["1/a", "1/x/c", "2/b"].iter().map(PathBuf::from).collect();
        assert_eq!(s.files, want);
        assert_eq!(s.skipped, 0);
        Ok(())
    }

    #[test]
    fn skips_hidden_entries() -> io::Result<()> {
        let dir = TestDir::new("scan-hidden")?;
        dir.write("1/a", b"a")?;
        dir.write(".DS_Store", b"x")?;
        dir.write("1/.hidden/b", b"b")?;
        let s = scan(dir.path())?;
        assert_eq!(s.files, vec![PathBuf::from("1/a")]);
        assert_eq!(s.skipped, 2);
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn skips_symlinks() -> io::Result<()> {
        let dir = TestDir::new("scan-link")?;
        dir.write("1/a", b"a")?;
        std::os::unix::fs::symlink(dir.path().join("1/a"), dir.path().join("1/l"))?;
        let s = scan(dir.path())?;
        assert_eq!(s.files.len(), 1);
        assert_eq!(s.skipped, 1);
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlink_root() -> io::Result<()> {
        let dir = TestDir::new("scan-root")?;
        dir.write("real/1/a", b"a")?;
        std::os::unix::fs::symlink(dir.path().join("real"), dir.path().join("link"))?;
        assert!(scan(&dir.path().join("link")).is_err());
        assert!(scan(&dir.path().join("real/1/a")).is_err());
        assert!(scan(&dir.path().join("real")).is_ok());
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn resolves_operator_symlink_root_once() -> io::Result<()> {
        let dir = TestDir::new("scan-resolve")?;
        dir.write("real/1/a", b"a")?;
        std::os::unix::fs::symlink(dir.path().join("real"), dir.path().join("link"))?;
        let root = resolve_root(&dir.path().join("link"))?;
        assert_eq!(root, std::fs::canonicalize(dir.path().join("real"))?);
        assert_eq!(scan(&root)?.files, vec![PathBuf::from("1/a")]);
        assert!(resolve_root(&dir.path().join("real/1/a")).is_err());
        assert!(resolve_root(&dir.path().join("missing")).is_err());
        Ok(())
    }
}
