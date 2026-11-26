---
id: decision-4
title: Mailpit as dev mail catcher
date: '2026-11-26T12:24:40Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
OTP login and notifications need a local mail catcher usable by agents in e2e tests. MailHog is unmaintained.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
Mailpit on mail.mapx.rs; e2e tests read OTP codes through its HTTP API.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
MailHog.
<!-- SECTION:ALTERNATIVES:END -->

