# End-to-end tests

Playwright drives headless Chromium against the app. Specs live in
`web/e2e/` (`*.spec.ts`), helpers in `web/e2e/lib/`. They have their own
TypeScript project (`web/tsconfig.e2e.json`, typechecked by the gate) and are
excluded from vitest and from the app build.

## Setup

```sh
npm ci
npm run e2e:install    # download Playwright's Chromium (once per Playwright version)
```

Browsers go to Playwright's user cache (`~/Library/Caches/ms-playwright` on
macOS, `~/.cache/ms-playwright` on Linux), never into the repo. On a bare
Linux host, system libraries may be missing: `npx playwright install-deps chromium`
(needs root).

## Run

```sh
npm run e2e                                         # this checkout, Vite dev server
MAPX_E2E_BASE_URL=http://app.mapx.rs npm run e2e    # the docker stack
npm run e2e -- smoke                                # filter by file name
npm run e2e -- --headed                             # watch the browser
```

| Variable            | Default               | Meaning                                         |
|---------------------|-----------------------|-------------------------------------------------|
| `MAPX_E2E_BASE_URL` | unset                 | App under test; unset starts the Vite dev server |
| `MAPX_E2E_PORT`     | `4180`                | Port of that dev server (never reused)          |
| `MAPX_MAILPIT_URL`  | `http://mail.mapx.rs` | Mailpit API                                     |
| `MAPX_API_PROXY`    | `http://api.mapx.rs`  | Where the dev server sends `/api` (docs/auth.md) |

Without `MAPX_E2E_BASE_URL`, Playwright starts the Vite dev server of the
current checkout on its own port and stops it afterwards, so a worktree tests
its own code. The `app` container serves the last image built by
`npm run stack:up`, which may lag behind the checkout.

Traces of failed tests are kept in `web/test-results/` (git-ignored):
`npx playwright show-trace <trace.zip>` from `web/`.

## Mails

`latestMailFor(address, { timeoutMs })` in `web/e2e/lib/mailpit.ts` polls the
Mailpit API (stack service `mail`) until a mail to that exact address (To,
Cc or Bcc, case-insensitive) arrives and returns its sender, recipients,
subject, text and HTML. It searches with `addressed:`, pages through all
results, and `timeoutMs` bounds every request and poll together. Use a
unique address per test (`e2e-<uuid>@mapx.test`) so parallel tests never
read each other's mails.

`mailpitReachable()` is false only when nothing answers; an HTTP error or a
non-JSON answer throws. Specs that need Mailpit skip with
`Mailpit unreachable at <url>; npm run stack:up` when it is down, unless
`MAPX_E2E_REQUIRE_MAILPIT=1` (set by the gate), which makes them fail.

## Map

`map.spec.ts` and `shell.spec.ts` drive the real MapLibre map (WebGL through
Chromium's SwiftShader) and read it through `window.__mapx_map`, set only
when Vite runs with `--mode e2e` (the Playwright dev server). That server
builds the app with the asset base `http://assets.mapx.test/s3`; the `test`
of `e2e/lib/test.ts` answers it on every page from `e2e/lib/assets.ts`
(generated PMTiles, mask; glyphs and sprites absent), and the style's
terrain and imagery hosts with 404, so the gate never needs the internet.
`MAPX_E2E_LIVE=1` runs the live check of `map.spec.ts` against
`https://api.mapx.org/s3`. With `MAPX_E2E_BASE_URL` set these specs are
skipped: a production build has neither hook nor stand-in. Axe runs from
`e2e/lib/axe.ts` (WCAG 2.x A/AA); `color-contrast` is off there while the
MapX palette is used as published (TODO.md). `views.spec.ts`
(views panel, docs/views.md) uses the same hook and the `?views=1000`
fixture of the dev server, and is skipped the same way.

## Gate

`npm run check` probes the app with `scripts/e2e-probe.sh`
(`MAPX_E2E_BASE_URL`, default `http://app.mapx.rs`):

| Probe result                                   | Gate                                                   |
|------------------------------------------------|--------------------------------------------------------|
| answers below HTTP 400                         | step `e2e` runs the suite, Mailpit required          |
| default URL, no connection                     | `skip e2e (app.mapx.rs unreachable; npm run stack:up)` |
| HTTP 400 or more                               | `FAIL e2e (<host> answered HTTP <code>)`               |
| `MAPX_E2E_BASE_URL` set, no connection         | `FAIL e2e (<host> unreachable; MAPX_E2E_BASE_URL is set)` |

Lines name the host only, never credentials, path or query. Missing browsers
fail the step: `npm run e2e:install`.
