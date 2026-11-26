---
id: TASK-2
title: Docker stack with Traefik on *.mapx.rs
status: To Do
assignee: []
created_date: '2026-11-26T12:24:58Z'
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
- [ ] #1 docker compose brings up Traefik, Postgres+PostGIS, Meilisearch, Mailpit, local S3, api, app
- [ ] #2 app, api, search, mail, traefik .mapx.rs all respond through Traefik
- [ ] #3 npm run stack:up and stack:down work
- [ ] #4 No secret committed; example env file documented
<!-- AC:END -->
