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

Without `MAPX_E2E_BASE_URL`, Playwright starts the Vite dev server of the
current checkout on its own port and stops it afterwards, so a worktree tests
its own code. The `app` container serves the last image built by
`npm run stack:up`, which may lag behind the checkout.

Traces of failed tests are kept in `web/test-results/` (git-ignored):
`npx playwright show-trace <trace.zip>` from `web/`.

## Mails

`latestMailFor(address, { timeoutMs })` in `web/e2e/lib/mailpit.ts` polls the
Mailpit API (stack service `mail`) until a mail to that exact address arrives
and returns its sender, recipients, subject, text and HTML. Use a unique
address per test (`e2e-<uuid>@mapx.test`) so parallel tests never read each
other's mails. Specs that need Mailpit skip with
`Mailpit unreachable at <url>; npm run stack:up` when it is down.

## Gate

`npm run check` probes `MAPX_E2E_BASE_URL` (default `http://app.mapx.rs`).
When it answers, the step `e2e` runs the whole suite and must pass (missing
browsers fail it: `npm run e2e:install`); otherwise the gate prints
`skip e2e (app.mapx.rs unreachable; npm run stack:up)`.
