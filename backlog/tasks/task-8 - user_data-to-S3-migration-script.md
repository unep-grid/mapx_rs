---
id: TASK-8
title: user_data to S3 migration script
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-26T12:24:59Z'
updated_date: '2026-11-26T13:24:43Z'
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
- [ ] #1 Script uploads _legacy_data/user_data to the local S3 bucket with checksums
- [ ] #2 Re-running uploads nothing new (idempotent)
- [ ] #3 Report lists files linked to imported records and orphans
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
mapx-files (crates/files), rust-s3 0.38 no-TLS (decision-12; object_store failed cargo deny: CDLA root certs, chrono/humantime unmaintained). Keys user-data/<uid>/<md5> in bucket mapx, sha256+md5 metadata, ETag verified. Run 1: uploaded=36 verified=36; run 2: skipped=36. Link vs mapx_legacy: linked=8 orphans=28 history_only=0 references=278 dangling=270 (fixture holds only user 1 files). Gate exit=0.
<!-- SECTION:NOTES:END -->
