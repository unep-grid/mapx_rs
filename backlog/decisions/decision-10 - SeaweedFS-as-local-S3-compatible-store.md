---
updated_date: '2026-11-26T13:11:32Z'
id: decision-10
title: SeaweedFS as local S3-compatible store
date: '2026-11-26T12:41:40Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
PLAN.md open question: the dev stack needs an S3-compatible store for user files and large uploads (user_data migration, TASK-8). Licence and maintenance must be checked. MinIO community edition moved to source-only/maintenance mode in 2025 and is AGPL; Garage is AGPL and smaller; RustFS is young.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
Default: SeaweedFS (Apache-2.0, active weekly releases, multi-arch images) in single-node mode with its S3 gateway, dev stack only. Production S3 stays a deployment choice; code talks plain S3 API only.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
No vendor-specific API in the product. Swappable for any S3-compatible store by changing endpoint and credentials.
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
MinIO (AGPL, community maintenance mode), Garage (AGPL), RustFS (Apache-2.0, young), versitygw (Apache-2.0, POSIX gateway).
<!-- SECTION:ALTERNATIVES:END -->

