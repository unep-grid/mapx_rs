---
id: TASK-2
title: Docker stack with Traefik on *.mapx.rs
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T12:24:58Z'
updated_date: '2026-11-26T12:50:22Z'
labels:
  - infra
milestone: m-0
dependencies:
  - TASK-1
references:
  - PLAN.md
priority: high
type: task
ordinal: 2000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Agents and humans need the full stack locally with one command, on the hosts listed in PLAN.md (already in /etc/hosts). Must not collide with the legacy stack on port 8880.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 docker compose brings up Traefik, Postgres+PostGIS, Meilisearch, Mailpit, local S3, api, app
- [x] #2 app, api, search, mail, traefik .mapx.rs all respond through Traefik
- [x] #3 npm run stack:up and stack:down work
- [x] #4 No secret committed; example env file documented
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: scripts/stack-smoke.sh curls app/api/search/mail/traefik.mapx.rs through Traefik and prints one line per host + smoke exit=<code>; compose config validated with docker compose config -q.
2. docker/compose.yml, project name mapx-rs (no clash with legacy 'mapx' project), every port bound to 127.0.0.1; Traefik v3 on :80 (MAPX_HTTP_PORT), docker provider, exposedByDefault=false, dashboard on traefik.mapx.rs.
3. Services: db (docker/db Dockerfile: postgres 18 + PostGIS, decision-11), meilisearch, mailpit, s3 (SeaweedFS, decision-10), api (docker/api Dockerfile, multi-stage Rust, non-root), app (docker/app Dockerfile, vite build served by nginx-unprivileged with SPA fallback). Healthchecks on each.
4. Images pinned to exact versions released at least two weeks ago.
5. No secrets: dev-only defaults via ${VAR:-default}; docker/.env.example documents every variable; .env gitignored.
6. npm scripts stack:up, stack:down, stack:smoke; docs/stack.md.
7. Review by Codex, fix, gate, merge.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Review: Codex gpt-6.2-astra medium, 2 rounds, 9 findings, all fixed (explicit -p mapx-rs against COMPOSE_PROJECT_NAME pointing at legacy; dated debian runtime; TCP+PostGIS db healthcheck; api/s3 healthchecks; no proxy in probes; smoke body match and MAPX_SMOKE_TRIES validation; no shared cargo target cache across worktrees).
Verification: stack:up exit 0 with every service healthy from empty volumes; stack:smoke exit 0 (9 HTTP checks + PostGIS); smoke fails when app is stopped (502) and when the stack is down; stack:down leaves no mapx-rs container; legacy 'mapx' containers untouched; gate exit=0 with new compose config step.
Proposed decisions recorded with defaults: decision-10 SeaweedFS, decision-11 PostgreSQL 18 + PostGIS built from postgres image.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Dev stack in docker/compose.yml (project mapx-rs, always passed with -p): Traefik v3 (static file routes, no Docker socket) on 127.0.0.1:80 routing app/api/search/mail/traefik.mapx.rs; PostgreSQL 18 + PostGIS 3 built locally (multi-arch); Meilisearch; Mailpit; SeaweedFS S3 with signed-request auth; Rust api (non-root, debian slim) and React app (nginx-unprivileged, SPA fallback) built from the workspace. All third-party images pinned to exact versions at least two weeks old; every port bound to 127.0.0.1. npm scripts stack:up, stack:down, stack:smoke; scripts/stack-smoke.sh reads ports and credentials from the running containers and ends with smoke exit=<code>. docker/.env.example documents every override (dev-only defaults, .env gitignored). docs/stack.md explains usage. Gate gained a compose config step. Follow-ups: decisions 10 and 11 await acceptance; api db healthcheck dependency arrives with TASK-7.
<!-- SECTION:FINAL_SUMMARY:END -->
