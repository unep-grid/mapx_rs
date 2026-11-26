// SPDX-License-Identifier: GPL-3.0-or-later
//! Content digests stored as object metadata and checked after upload.

use md5::Md5;
use sha2::{Digest, Sha256};

/// Size and digests of one file, lowercase hex.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Digests {
    pub size: u64,
    pub sha256: String,
    pub md5: String,
}

/// Digests of `bytes`.
#[must_use]
pub fn digest(bytes: &[u8]) -> Digests {
    Digests {
        size: bytes.len() as u64,
        sha256: hex::encode(Sha256::digest(bytes)),
        md5: hex::encode(Md5::digest(bytes)),
    }
}

/// Content type sniffed from magic bytes; legacy files have no extension.
#[must_use]
pub fn content_type(bytes: &[u8]) -> &'static str {
    match bytes {
        [0xFF, 0xD8, 0xFF, ..] => "image/jpeg",
        [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, ..] => "image/png",
        [b'G', b'I', b'F', b'8', ..] => "image/gif",
        b if b.starts_with(b"RIFF") && b.get(8..12) == Some(&b"WEBP"[..]) => "image/webp",
        [b'%', b'P', b'D', b'F', b'-', ..] => "application/pdf",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_vectors() {
        let d = digest(b"abc");
        assert_eq!(d.size, 3);
        assert_eq!(
            d.sha256,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(d.md5, "900150983cd24fb0d6963f7d28e17f72");
        assert_eq!(digest(b"").md5, "d41d8cd98f00b204e9800998ecf8427e");
    }

    #[test]
    fn sniffs_images() {
        assert_eq!(content_type(&[0xFF, 0xD8, 0xFF, 0xE0]), "image/jpeg");
        assert_eq!(content_type(b"\x89PNG\r\n\x1a\n...."), "image/png");
        assert_eq!(content_type(b"RIFF\0\0\0\0WEBPVP8 "), "image/webp");
        assert_eq!(
            content_type(b"RIFF\0\0\0\0WAVE"),
            "application/octet-stream"
        );
        assert_eq!(content_type(b""), "application/octet-stream");
    }
}
