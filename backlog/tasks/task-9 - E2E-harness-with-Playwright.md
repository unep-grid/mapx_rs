---
id: TASK-9
title: E2E harness with Playwright
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T13:19:07Z'
updated_date: '2026-11-26T15:07:35Z'
labels:
  - infra
  - test
milestone: m-2
dependencies: []
priority: high
ordinal: 9000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
PLAN section 4 makes an end-to-end test part of every vertical slice, and later slices (OTP login) read mails through the Mailpit API. M2 is the first milestone with screens, so the harness must exist before them. It must work against both the Vite dev server and the docker stack on app.mapx.rs.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 npm script runs Playwright tests headless against a configurable base URL (dev server or app.mapx.rs)
- [x] #2 A smoke test opens the app and checks the shell renders without console errors
- [x] #3 A helper reads the latest mail for an address from the Mailpit API, covered by a test
- [x] #4 The gate runs the e2e suite when the stack is up and prints an explicit skip line otherwise
- [x] #5 Browsers are installed by a documented command; no binaries committed
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Add @playwright/test to the web workspace (pinned, licence-checked); playwright.config.ts with baseURL from MAPX_E2E_BASE_URL (default Vite dev server), headless chromium.
2. e2e/smoke.spec.ts: open the app, assert the shell renders, fail on any console error.
3. e2e/lib/mailpit.ts: latestMailFor(address) via Mailpit REST API (MAPX_MAILPIT_URL, default https://mail.mapx.rs); test sends a mail via Mailpit SMTP or API and reads it back.
4. npm scripts e2e / e2e:install (browsers installed by documented command, nothing committed).
5. Gate: probe base URL; run the suite when reachable, else print an explicit skip line.
6. Document in README / docs.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Codex review (GPT-6.2-Astra, medium): 1 blocker (gate skipped e2e on HTTP 4xx/5xx), 2 major (Mailpit optional in gate; Cc/Bcc missed), 4 minor (paging, deadline, networkidle, URL leak) — all fixed in cee9c0a with tests.
Gate on branch: all steps ok incl. `ok e2e`, gate exit=0. Playwright pinned 1.65.0 (1.65.1 < 2 weeks old).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Playwright e2e harness in web/e2e: `npm run e2e` (headless Chromium; MAPX_E2E_BASE_URL for app.mapx.rs, else own Vite dev server), `npm run e2e:install` (browsers in user cache, none committed). Smoke test fails on console/page errors. Mailpit helper latestMailFor() (addressed: search, exact To/Cc/Bcc match, paging, single deadline) with tests against live Mailpit and a fake server. Gate step via scripts/e2e-probe.sh: runs on reachable stack with Mailpit required, explicit skip line when unreachable, FAIL on HTTP errors or unreachable explicit URL; probe covered by node tests. Docs: docs/e2e.md, README. Verified: gate exit=0 with e2e run (10 tests). Follow-up: Mailpit test mails accumulate (pruned by MP_MAX_MESSAGES).
<!-- SECTION:FINAL_SUMMARY:END -->
