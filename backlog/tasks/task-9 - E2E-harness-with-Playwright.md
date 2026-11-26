---
id: TASK-9
title: E2E harness with Playwright
status: To Do
assignee: []
created_date: '2026-11-26T13:19:07Z'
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
- [ ] #1 npm script runs Playwright tests headless against a configurable base URL (dev server or app.mapx.rs)
- [ ] #2 A smoke test opens the app and checks the shell renders without console errors
- [ ] #3 A helper reads the latest mail for an address from the Mailpit API, covered by a test
- [ ] #4 The gate runs the e2e suite when the stack is up and prints an explicit skip line otherwise
- [ ] #5 Browsers are installed by a documented command; no binaries committed
<!-- AC:END -->
