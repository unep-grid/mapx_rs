---
updated_date: '2026-11-26T14:33:31Z'
id: decision-12
title: rust-s3 as S3 client, user-data key layout
date: '2026-11-26T13:24:00Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
TASK-8 needs an S3 client in Rust for the user_data migration (and later the API). Constraints: licence and advisories must pass cargo deny (deny.toml), small footprint, release at least two weeks old, plain S3 API (decision-10).

Tried first: object_store 0.14.2 (Apache Arrow). Its aws feature forces reqwest/rustls, which pulls webpki-root-certs (CDLA-Permissive-2.0, not in the allowlist) and aws-lc-rs; and its core dependencies chrono and humantime are flagged unmaintained by RustSec, so cargo deny fails. Changing the licence allowlist or ignoring advisories is a policy change left to the maintainer.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
Default applied: rust-s3 0.38.0 (MIT, released 2026-10-04), default features off, feature with-tokio only (reqwest 0.12 without TLS). cargo deny passes. Separate binary crate crates/files (mapx-files) so it does not collide with crates/importer.

Key layout: bucket mapx, path-style, legacy files at user-data/<legacy user id>/<md5> (same tail as the legacy /userdata/<user id>/<md5> URL). Objects carry x-amz-meta-sha256 and x-amz-meta-md5; ETag (MD5 of single-part upload) is checked after upload. docs/storage.md.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
No TLS backend in the client. Production TLS is terminated by Kubernetes ingress (Traefik + Let's Encrypt), so an in-cluster S3 reached over HTTP needs none. Only an external HTTPS S3 provider would require a TLS feature (rustls + root store), to be cleared with cargo deny. rust-s3 has a single main maintainer and pulls sysinfo; swapping the client only touches crates/files/src/store.rs.
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
object_store 0.14 (fails cargo deny as above; no bucket API). aws-sdk-s3 (heavy, aws-lc-sys by default). Hand-written SigV4 over reqwest (small, but own signing code to audit).
<!-- SECTION:ALTERNATIVES:END -->

