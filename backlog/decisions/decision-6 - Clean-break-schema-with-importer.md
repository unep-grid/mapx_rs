---
id: decision-6
title: Clean-break schema with importer
date: '2026-11-26T12:24:40Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
Legacy DB dump and user data must load into the new stack; the legacy schema carries drift and security debt.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
New schema designed for MapX 2.0; an idempotent importer reads a legacy pg_dump and user_data and produces a validation report. Redis is dropped.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
Reuse the legacy schema as-is.
<!-- SECTION:ALTERNATIVES:END -->

