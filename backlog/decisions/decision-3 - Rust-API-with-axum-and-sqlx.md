---
id: decision-3
title: Rust API with axum and sqlx
date: '2026-11-26T12:24:40Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
The legacy Node API had SQL built from strings. The new API must be fast, small, stateless and safe by construction.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
Rust: axum, tokio, tower, sqlx with typed/compile-checked queries; no string-built SQL. Stateless API to scale horizontally.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
Actix-web; Diesel/SeaORM.
<!-- SECTION:ALTERNATIVES:END -->

