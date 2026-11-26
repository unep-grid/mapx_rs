// SPDX-License-Identifier: GPL-3.0-or-later
//! S3 access through `rust-s3` (plain S3 API, decision-10). Errors carry
//! status codes only: client messages can embed object keys.

use s3::creds::Credentials;
use s3::{Bucket as S3Bucket, BucketConfiguration, Region};

use crate::checksum::{Digests, digest};
use crate::plan::{META_MD5, META_SHA256, Remote};

/// Connection settings.
#[derive(Debug, Clone)]
pub struct S3Config {
    pub endpoint: String,
    pub region: String,
    pub bucket: String,
    pub access_key: String,
    pub secret_key: String,
}

/// Store error with a short, path-free description.
#[derive(Debug)]
pub struct StoreError(pub String);

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for StoreError {}

fn kind(e: &s3::error::S3Error) -> StoreError {
    use s3::error::S3Error as E;
    StoreError(
        match e {
            E::HttpFailWithBody(code, _) => return StoreError(format!("http {code}")),
            E::Reqwest(_) => "S3 endpoint unreachable",
            E::Credentials(_) => "invalid credentials",
            E::Region(_) => "invalid region",
            _ => "request failed",
        }
        .to_owned(),
    )
}

fn status(code: u16) -> StoreError {
    StoreError(format!("http {code}"))
}

/// Outcome of a create-bucket call: 200 created; 409 accepted only with
/// `BucketAlreadyOwnedByYou`. `BucketAlreadyExists` (someone else's) and any
/// other answer fail closed.
///
/// # Errors
/// Returns an error for every other status or 409 code.
pub fn classify_create(code: u16, body: &str) -> Result<Bucket, StoreError> {
    match code {
        200 => Ok(Bucket::Created),
        409 if body.contains("<Code>BucketAlreadyOwnedByYou</Code>") => Ok(Bucket::Existing),
        409 if body.contains("<Code>BucketAlreadyExists</Code>") => Err(StoreError(
            "bucket name taken by another account (BucketAlreadyExists)".into(),
        )),
        code => Err(StoreError(format!("bucket creation failed (http {code})"))),
    }
}

/// Whether the bucket was created by this run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Bucket {
    Created,
    Existing,
}

/// One S3 bucket, path-style addressing.
#[derive(Debug)]
pub struct Store {
    bucket: Box<S3Bucket>,
    region: Region,
    credentials: Credentials,
}

impl Store {
    /// Build a client; no request is sent.
    ///
    /// # Errors
    /// Returns an error when the configuration is invalid.
    pub fn new(cfg: &S3Config) -> Result<Self, StoreError> {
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
        let bucket = S3Bucket::new(&cfg.bucket, region.clone(), credentials.clone())
            .map_err(|e| kind(&e))?
            .with_path_style();
        Ok(Self {
            bucket,
            region,
            credentials,
        })
    }

    /// Create the bucket when missing.
    ///
    /// # Errors
    /// Returns an error when the bucket can be neither created nor found.
    pub async fn ensure_bucket(&self) -> Result<Bucket, StoreError> {
        let resp = S3Bucket::create_with_path_style(
            &self.bucket.name,
            self.region.clone(),
            self.credentials.clone(),
            BucketConfiguration::private(),
        )
        .await
        .map_err(|e| kind(&e))?;
        classify_create(resp.response_code, &resp.response_text)
    }

    /// Size, `ETag` and checksum metadata of `key`, `None` when absent.
    ///
    /// # Errors
    /// Returns an error on any failure other than "not found".
    pub async fn head(&self, key: &str) -> Result<Option<Remote>, StoreError> {
        let (h, code) = self.bucket.head_object(key).await.map_err(|e| kind(&e))?;
        match code {
            200 => {
                let size = h
                    .content_length
                    .and_then(|n| u64::try_from(n).ok())
                    .ok_or_else(|| StoreError("missing content length".into()))?;
                let meta = |k: &str| h.metadata.as_ref().and_then(|m| m.get(k)).cloned();
                Ok(Some(Remote {
                    size,
                    e_tag: h.e_tag.clone(),
                    sha256: meta(META_SHA256),
                    md5: meta(META_MD5),
                    content_sha256: None,
                }))
            }
            404 => Ok(None),
            code => Err(status(code)),
        }
    }

    /// [`Self::head`], then, when size and metadata match `local`, the body is
    /// read back and hashed (`content_sha256`). The body is held in memory;
    /// its size equals the local size, already bounded by the caller.
    ///
    /// # Errors
    /// Returns an error when a request fails.
    pub async fn inspect(&self, key: &str, local: &Digests) -> Result<Option<Remote>, StoreError> {
        let Some(mut remote) = self.head(key).await? else {
            return Ok(None);
        };
        if remote.metadata_matches(local) {
            let resp = self.bucket.get_object(key).await.map_err(|e| kind(&e))?;
            if resp.status_code() != 200 {
                return Err(status(resp.status_code()));
            }
            remote.content_sha256 = Some(digest(resp.bytes()).sha256);
        }
        Ok(Some(remote))
    }

    /// Single-part upload with checksums as object metadata.
    ///
    /// # Errors
    /// Returns an error when the upload fails.
    pub async fn put(
        &self,
        key: &str,
        bytes: &[u8],
        d: &Digests,
        content_type: &'static str,
    ) -> Result<(), StoreError> {
        let resp = self
            .bucket
            .put_object_builder(key, bytes)
            .with_content_type(content_type)
            .with_metadata(META_SHA256, &d.sha256)
            .and_then(|r| r.with_metadata(META_MD5, &d.md5))
            .map_err(|e| kind(&e))?
            .execute()
            .await
            .map_err(|e| kind(&e))?;
        match resp.status_code() {
            200 => Ok(()),
            code => Err(status(code)),
        }
    }

    /// Delete `key` (tests clean up their own prefix).
    ///
    /// # Errors
    /// Returns an error when the delete fails.
    pub async fn delete(&self, key: &str) -> Result<(), StoreError> {
        let resp = self.bucket.delete_object(key).await.map_err(|e| kind(&e))?;
        match resp.status_code() {
            200 | 204 => Ok(()),
            code => Err(status(code)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bucket_creation_fails_closed() {
        let owned = "<Error><Code>BucketAlreadyOwnedByYou</Code></Error>";
        let taken = "<Error><Code>BucketAlreadyExists</Code></Error>";
        assert_eq!(classify_create(200, "").ok(), Some(Bucket::Created));
        assert_eq!(classify_create(409, owned).ok(), Some(Bucket::Existing));
        assert!(classify_create(409, taken).is_err());
        assert!(classify_create(409, "<Error><Code>OperationAborted</Code></Error>").is_err());
        assert!(classify_create(409, "").is_err());
        assert!(classify_create(403, owned).is_err());
    }
}
