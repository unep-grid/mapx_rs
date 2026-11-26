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

/// Walk `root` recursively without following symlinks.
///
/// # Errors
/// Returns the first I/O error met while reading a directory.
pub fn scan(root: &Path) -> io::Result<Scan> {
    let mut out = Scan::default();
    let mut stack = vec![PathBuf::new()];
    while let Some(rel) = stack.pop() {
        for entry in std::fs::read_dir(root.join(&rel))? {
            let entry = entry?;
            let kind = entry.file_type()?;
            let child = rel.join(entry.file_name());
            if kind.is_dir() {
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
}
