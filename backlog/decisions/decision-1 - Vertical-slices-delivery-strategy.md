---
id: decision-1
title: Vertical slices delivery strategy
date: '2026-11-26T12:24:39Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
The draft hesitated between UI-first (mockup) and API-first (accessmod_rs style). API-first shows nothing for a long time; UI-first risks rework on mocked data.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
Foundations first (stack, gate, importer), then one feature per slice: OpenAPI contract, Rust endpoint + tests, React screen, e2e test, checked against legacy doc and stack.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
API first; UI mockup first.
<!-- SECTION:ALTERNATIVES:END -->

