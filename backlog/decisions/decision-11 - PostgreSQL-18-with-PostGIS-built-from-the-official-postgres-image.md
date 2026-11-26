---
updated_date: '2026-11-26T13:11:33Z'
id: decision-11
title: PostgreSQL 18 with PostGIS built from the official postgres image
date: '2026-11-26T12:41:40Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
postgis/postgis publishes amd64 images only; agents and devs run on arm64 Macs. Emulation is slow and fragile.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
Default: build docker/db from postgres:18 (Debian trixie) plus the PGDG postgresql-18-postgis-3 package. PostgreSQL 18 is the current stable major; the legacy dump (PG 16) is imported by the importer, not restored as-is.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
Multi-arch, one small Dockerfile to maintain. Major upgrades are a one-line change plus a dump/restore.
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
postgis/postgis (amd64 only), third-party multi-arch PostGIS images, PostgreSQL 16 to match legacy.
<!-- SECTION:ALTERNATIVES:END -->

