---
updated_date: '2026-11-26T14:33:32Z'
id: decision-13
title: New core schema (first slice)
date: '2026-11-26T13:38:45Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
Legacy MapX has no foreign keys, JSONB role arrays with mixed number/string ids, versioned sources/views (pid PK + repeated id), multi-shape JSON fields and 689 dynamically named data tables (doc-2). decision-6 requires a clean-break schema loaded by an idempotent importer with a validation report.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
Default applied (TASK-7), see docs/schema.md:
- Relational core with foreign keys: users (email citext unique, legacy key not imported), projects, project_members (one row per user, highest role, enum project_role), project_contacts, project_external_views, themes, translations (id, language, value), countries, gemet_terms, config.
- Versioned items: sources/views hold the stable id and the type of the latest supported version; source_versions/view_versions keep every legacy row with its own type (version id = legacy pid); unsupported versions quarantined by pid in importer.quarantine. readers/editor_groups as an access_groups domain; user grants in *_version_readers and *_version_editors (ids given as numbers or strings); sources_current/views_current views.
- Email collisions under citext: import refused by default; --merge-email-collisions keeps the lowest id and remaps memberships, grants and authorship.
- View/source payloads stay JSONB with exact numbers; multi-shape fields get one shape; unexpected values move under data._legacy instead of being dropped.
- Data tables go to schema layers, names, column types and SRID unchanged; SRID-0 tables reported, not transformed.
- Importer bridge: postgres_fdw server + typed foreign tables (legacy.mx_*) in importer-owned migrations; all reads and writes are typed sqlx queries; dynamic data tables copied server-side by a PL/pgSQL function with format(%I) and catalog checks.
- Safety: target must carry the comment 'mapx import target'; bridge and direct legacy connection proven to reach the same database; stale credentials dropped at start; TLS options forwarded; errors show step + SQLSTATE only.
- Idempotency by truncate-and-reload: core in one transaction (batched UNNEST inserts), each layer in its own transaction, stale layers pruned. Each run recorded in importer.import_runs (ok/failed).
- Validation by independent reconciliation: importer.expected (SQL over the legacy foreign tables and catalog) vs importer.actual (target), 21 checks; differences must match an accepted exclusion with a reason, else the run fails. Layers compared in 256 row-hash buckets.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
+ FK integrity and normalised roles and grants from day one; typed queries everywhere; exact legacy ids kept (pid, user ids) so links and URLs survive.
+ Re-running converges to the same state; every legacy key is either imported or excluded with a reason.
- The target must allow postgres_fdw (superuser or equivalent during import); credentials live in a user mapping only during a run. Production needs a dedicated read-only legacy role (follow-up).
- Truncate-and-reload is only valid before cutover; core and layers commit separately, so a staging-then-switch import is needed for prod (M7 rehearsal).
- Legacy DB logic (triggers, cdb_*bins, mx_encrypt, mx_getgeojsonquery, tilebbox) is not ported; user key, username, UI caches and obsolete target arrays are dropped.
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
- Reuse the legacy schema (rejected by decision-6).
- Upsert by legacy id: keeps rows deleted in legacy, needs per-table diff logic.
- Read legacy through a second sqlx pool: query macros check one schema per build; would need string-built SQL for 689 tables.
- dblink or COPY through Rust: string-built SQL or no typed reads.
- JSONB role arrays kept as-is: no FK, mixed id types.
<!-- SECTION:ALTERNATIVES:END -->

