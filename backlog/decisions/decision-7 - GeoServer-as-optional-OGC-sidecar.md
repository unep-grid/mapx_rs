---
id: decision-7
title: GeoServer as optional OGC sidecar
date: '2026-11-26T12:24:40Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
External services depend on OGC endpoints, but MapX itself does not need GeoServer.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
The API serves everything itself (vector tiles from PostGIS, queries, downloads). It periodically publishes selected views to a GeoServer sidecar for OGC compliance. MapX never depends on it.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
Drop GeoServer; keep it on the critical path.
<!-- SECTION:ALTERNATIVES:END -->

