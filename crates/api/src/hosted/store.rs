// SPDX-License-Identifier: GPL-3.0-or-later
//! The object store of hosted files (D-10, D-12, D-20): the `mapx` bucket of
//! an S3-compatible service through `rust-s3`, or memory in tests. Errors
//! carry status codes only: client messages can embed object keys.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

use s3::creds::Credentials;
use s3::{Bucket, BucketConfiguration, Region};
use sha2::{Digest, Sha256};
use tokio::io::AsyncReadExt;

/// Connection settings (`MAPX_S3_*`); `Debug` hides the keys.
#[derive(Clone)]
pub struct S3Config {
    pub endpoint: String,
    pub region: String,
    pub bucket: String,
    pub access_key: String,
    pub secret_key: String,
}

/// A store failure, without keys or service messages.
#[derive(Debug)]
pub struct StoreError(pub String);

impl std::fmt::Debug for S3Config {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("S3Config")
            .field("endpoint", &self.endpoint)
            .field("region", &self.region)
            .field("bucket", &self.bucket)
            .finish_non_exhaustive()
    }
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for StoreError {}

fn kind(e: &s3::error::S3Error) -> StoreError {
    use s3::error::S3Error as E;
    StoreError(match e {
        E::HttpFailWithBody(code, _) => format!("http {code}"),
        E::Reqwest(_) => "S3 endpoint unreachable".to_owned(),
        E::Credentials(_) => "invalid credentials".to_owned(),
        _ => "request failed".to_owned(),
    })
}

fn status(code: u16) -> StoreError {
    StoreError(format!("http {code}"))
}

/// A client of one bucket (no Debug: it holds the credentials).
#[derive(Clone)]
#[allow(missing_debug_implementations)]
pub struct S3Client {
    bucket: Box<Bucket>,
    region: Region,
    credentials: Credentials,
}

/// Where hosted files live.
#[derive(Clone)]
pub enum Objects {
    S3(Box<S3Client>),
    /// Kept in memory: tests, and a stack without S3 is refused instead.
    Memory(Arc<Mutex<HashMap<String, Vec<u8>>>>),
}

impl std::fmt::Debug for Objects {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::S3(_) => "Objects::S3",
            Self::Memory(_) => "Objects::Memory",
        })
    }
}

/// A buffer that refuses bytes past `cap` (a read is bounded by its range).
struct Capped {
    bytes: Vec<u8>,
    cap: usize,
}

impl tokio::io::AsyncWrite for Capped {
    fn poll_write(
        mut self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
        buf: &[u8],
    ) -> std::task::Poll<std::io::Result<usize>> {
        if self.bytes.len().saturating_add(buf.len()) > self.cap {
            return std::task::Poll::Ready(Err(std::io::Error::other("more than the range")));
        }
        self.bytes.extend_from_slice(buf);
        std::task::Poll::Ready(Ok(buf.len()))
    }
    fn poll_flush(
        self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        std::task::Poll::Ready(Ok(()))
    }
    fn poll_shutdown(
        self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        std::task::Poll::Ready(Ok(()))
    }
}

/// Bytes read at once when a file is hashed.
const CHUNK: usize = 1024 * 1024;

/// The SHA-256 of a file, lowercase hex, read in chunks (never held whole).
///
/// # Errors
/// The file cannot be read.
pub async fn sha256_file(path: &Path) -> std::io::Result<String> {
    let mut file = tokio::fs::File::open(path).await?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; CHUNK];
    loop {
        let n = file.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex(&hasher.finalize()))
}

fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    bytes
        .iter()
        .fold(String::with_capacity(bytes.len() * 2), |mut s, b| {
            let _ = write!(s, "{b:02x}");
            s
        })
}

impl Objects {
    /// A client of `cfg`; no request is sent.
    ///
    /// # Errors
    /// The configuration is invalid.
    pub fn s3(cfg: &S3Config) -> Result<Self, StoreError> {
        let region = Region::Custom {
            region: cfg.region.clone(),
            endpoint: cfg.endpoint.trim_end_matches('/').to_owned(),
        };
        let credentials = Credentials::new(
            Some(&cfg.access_key),
            Some(&cfg.secret_key),
            None,
            None,
            None,
        )
        .map_err(|_| StoreError("invalid credentials".into()))?;
        let bucket = Bucket::new(&cfg.bucket, region.clone(), credentials.clone())
            .map_err(|e| kind(&e))?
            .with_path_style();
        Ok(Self::S3(Box::new(S3Client {
            bucket,
            region,
            credentials,
        })))
    }

    /// An empty store in memory.
    #[must_use]
    pub fn memory() -> Self {
        Self::Memory(Arc::new(Mutex::new(HashMap::new())))
    }

    /// Creates the bucket when missing (private); 409 only when it is ours.
    ///
    /// # Errors
    /// It can be neither created nor found.
    pub async fn ensure_bucket(&self) -> Result<(), StoreError> {
        let Self::S3(c) = self else {
            return Ok(());
        };
        let S3Client {
            bucket,
            region,
            credentials,
        } = c.as_ref();
        let resp = Bucket::create_with_path_style(
            &bucket.name,
            region.clone(),
            credentials.clone(),
            BucketConfiguration::private(),
        )
        .await
        .map_err(|e| kind(&e))?;
        match resp.response_code {
            200 => Ok(()),
            409 if resp
                .response_text
                .contains("<Code>BucketAlreadyOwnedByYou</Code>") =>
            {
                Ok(())
            }
            code => Err(status(code)),
        }
    }

    /// Stores the file at `path` as `key` (multipart past the first part).
    ///
    /// # Errors
    /// The file cannot be read or the store refuses it.
    pub async fn put_file(
        &self,
        key: &str,
        path: &Path,
        content_type: &str,
    ) -> Result<(), StoreError> {
        match self {
            Self::S3(c) => {
                let bucket = &c.bucket;
                let mut file = tokio::fs::File::open(path)
                    .await
                    .map_err(|_| StoreError("file unreadable".into()))?;
                let resp = bucket
                    .put_object_stream_with_content_type(&mut file, key, content_type)
                    .await
                    .map_err(|e| kind(&e))?;
                match resp.status_code() {
                    200 => Ok(()),
                    code => Err(status(code)),
                }
            }
            Self::Memory(map) => {
                let bytes = tokio::fs::read(path)
                    .await
                    .map_err(|_| StoreError("file unreadable".into()))?;
                map.lock()
                    .map_err(|_| StoreError("poisoned".into()))?
                    .insert(key.to_owned(), bytes);
                Ok(())
            }
        }
    }

    /// Bytes `first..=last` of `key`; `None` when it is not there.
    ///
    /// # Errors
    /// The store fails.
    pub async fn read(
        &self,
        key: &str,
        first: u64,
        last: u64,
    ) -> Result<Option<Vec<u8>>, StoreError> {
        match self {
            Self::S3(c) => {
                // Never more than asked, even from a store that ignores `Range`.
                let cap = usize::try_from(last - first + 1).unwrap_or(usize::MAX);
                let mut out = Capped {
                    bytes: Vec::new(),
                    cap,
                };
                let code = c
                    .bucket
                    .get_object_range_to_writer(key, first, Some(last), &mut out)
                    .await
                    .map_err(|e| kind(&e))?;
                match code {
                    206 => Ok(Some(out.bytes)),
                    404 => Ok(None),
                    code => Err(status(code)),
                }
            }
            Self::Memory(map) => {
                let map = map.lock().map_err(|_| StoreError("poisoned".into()))?;
                Ok(map.get(key).map(|b| {
                    let end = usize::try_from(last.saturating_add(1))
                        .unwrap_or(usize::MAX)
                        .min(b.len());
                    let start = usize::try_from(first).unwrap_or(usize::MAX).min(end);
                    b[start..end].to_vec()
                }))
            }
        }
    }

    /// Removes `key`; absent is fine.
    ///
    /// # Errors
    /// The store fails.
    pub async fn delete(&self, key: &str) -> Result<(), StoreError> {
        match self {
            Self::S3(c) => {
                let bucket = &c.bucket;
                let resp = bucket.delete_object(key).await.map_err(|e| kind(&e))?;
                match resp.status_code() {
                    200 | 204 | 404 => Ok(()),
                    code => Err(status(code)),
                }
            }
            Self::Memory(map) => {
                map.lock()
                    .map_err(|_| StoreError("poisoned".into()))?
                    .remove(key);
                Ok(())
            }
        }
    }

    /// Keys held in memory (tests).
    #[must_use]
    pub fn memory_keys(&self) -> Vec<String> {
        match self {
            Self::Memory(map) => map
                .lock()
                .map(|m| m.keys().cloned().collect())
                .unwrap_or_default(),
            Self::S3(_) => Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn memory_reads_ranges_and_deletes() {
        let dir = std::env::temp_dir().join(format!("mapx-hosted-{}", std::process::id()));
        tokio::fs::create_dir_all(&dir).await.expect("dir");
        let path = dir.join("a.bin");
        tokio::fs::write(&path, b"0123456789").await.expect("write");
        let o = Objects::memory();
        o.put_file("sources/s/x.bin", &path, "application/octet-stream")
            .await
            .expect("put");
        assert_eq!(
            o.read("sources/s/x.bin", 2, 4).await.expect("read"),
            Some(b"234".to_vec())
        );
        assert_eq!(
            o.read("sources/s/x.bin", 8, 99).await.expect("read"),
            Some(b"89".to_vec())
        );
        assert_eq!(o.read("nope", 0, 1).await.expect("read"), None);
        o.delete("sources/s/x.bin").await.expect("delete");
        assert!(o.memory_keys().is_empty());
        assert_eq!(
            sha256_file(&path).await.expect("hash"),
            "84d89877f0d4041efb6bf91a16f0248f2fd573e6af05c19f96bedb9f882f7882"
        );
        let _ = tokio::fs::remove_dir_all(&dir).await;
    }
}
