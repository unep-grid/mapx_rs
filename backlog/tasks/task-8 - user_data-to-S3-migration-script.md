---
id: TASK-8
title: user_data to S3 migration script
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T12:24:59Z'
updated_date: '2026-11-26T13:32:37Z'
labels:
  - data
  - infra
milestone: m-1
dependencies:
  - TASK-2
  - TASK-6
references:
  - _legacy_data/user_data
type: feature
ordinal: 8000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
User files (uploads, assets) move to S3 in MapX 2.0. A script must copy legacy user_data to the S3 store and link it to imported records.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Script uploads _legacy_data/user_data to the local S3 bucket with checksums
- [x] #2 Re-running uploads nothing new (idempotent)
- [x] #3 Report lists files linked to imported records and orphans
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Agent in worktree: new crate crates/files (mapx-files), S3 client choice recorded (decision-12).
2. Walk user_data, checksum, upload with verification, idempotent skip.
3. Link report against the scratch legacy DB.
4. Codex review, fixes, gate, ff merge.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
mapx-files (crates/files), rust-s3 0.38 no-TLS (decision-12; object_store failed cargo deny: CDLA root certs, chrono/humantime unmaintained). Keys user-data/<uid>/<md5> in bucket mapx, sha256+md5 metadata, ETag verified. Run 1: uploaded=36 verified=36; run 2: skipped=36. Link vs mapx_legacy: linked=8 orphans=28 history_only=0 references=278 dangling=270 (fixture holds only user 1 files). Gate exit=0.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
npm run legacy:files (scripts/legacy-files.sh, crate mapx-files) copies _legacy_data/user_data to bucket mapx under user-data/<legacy uid>/<md5> (docs/storage.md), storing sha256 and md5 metadata, reading each object back to verify; the same integrity criteria decide skips, so a bad object is replaced, never skipped. Symlinks refused, size limit enforced while reading (512 MiB per file, in-memory PUT), secrets from env only, bucket conflicts fail closed. Link report from the marked scratch DB (read-only session): light data gives linked 8, orphans 28, dangling refs 270 of 278 (the user_data copy only holds user 1). Second run: 36 skipped, 0 uploaded. 22 unit + 3 S3 integration tests (skip only when S3 config is absent). Client rust-s3 0.38 without TLS (decision-12; TLS terminated by ingress). Codex review: 10 findings, 9 applied, conditional PUTs replaced by a documented single-writer assumption. Gate exit=0.
<!-- SECTION:FINAL_SUMMARY:END -->
