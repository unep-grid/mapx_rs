# MapX 2.0

Port of [MapX](https://www.mapx.org) to a Rust API and a React UI.
Licence: GPL-3.0-or-later ([docs/licensing.md](docs/licensing.md)).

- **Plan** (goals, architecture, milestones): [PLAN.md](PLAN.md)
- **Open work**: [TODO.md](TODO.md) · **Decisions**: [docs/decisions.md](docs/decisions.md)
- **Rules for agents**: [AGENTS.md](AGENTS.md)
- **Dev stack details**: [docs/stack.md](docs/stack.md)
- **End-to-end tests**: [docs/e2e.md](docs/e2e.md)

## Prerequisites

| Tool                                                      | Version         | Used for                   |
|-----------------------------------------------------------|-----------------|----------------------------|
| [Node.js](https://nodejs.org)                             | `^24.15 \|\| >=26` | web app, scripts, gate  |
| [Rust](https://rustup.rs)                                 | 1.92+           | API and importer           |
| [cargo-deny](https://github.com/EmbarkStudios/cargo-deny) | 0.21+           | licence and advisory check |
| [Docker](https://docs.docker.com) with Compose v2         | recent          | dev stack                  |
| curl with `--aws-sigv4`                                   | 7.75+           | stack smoke test (S3)      |

```sh
cargo install --locked cargo-deny
npm ci                               # install the web and script dependencies
npm run e2e:install                  # Playwright's Chromium for e2e tests (user cache, not the repo)
```

The dev hosts must resolve to `127.0.0.1`; add this line to `/etc/hosts`:

```
127.0.0.1 app.mapx.rs api.mapx.rs search.mapx.rs mail.mapx.rs traefik.mapx.rs
```

## Run

```sh
npm run stack:up       # build and start the docker stack, wait for health checks
npm run stack:smoke    # one line per check; last line "smoke exit=<code>", 0 = healthy
```

Then open http://app.mapx.rs (app), http://api.mapx.rs/health (API),
http://mail.mapx.rs (caught mails). Ports and services: [docs/stack.md](docs/stack.md).

### Dev accounts

There are no passwords: sign in with any address, then read the code at
http://mail.mapx.rs (Mailpit catches every mail; nothing leaves the machine).
Use the reserved `.test` domain:

| Address | Use |
|---|---|
| `admin@mapx.test` | root (administrator of every project) |
| `publisher@mapx.test` | publisher in the dev projects; may create projects |
| `member@mapx.test` | member in the dev projects |
| `visitor@mapx.test` | signed in, no role |
| `e2e-admin@mapx.test` | e2e specs: admin of `MX-DEV-SETTINGS`; may create projects |
| `e2e-<uuid>@mapx.test` | e2e specs, one fresh address per test |

`npm run stack:seed` creates the accounts above and three projects.
publisher@ and member@ have their roles in `MX-DEV-PRIVATE` and
`MX-DEV-PUBLIC`; admin@ (id 910001) is root (the stack's `MAPX_ROOT_IDS`), visitor@ is
a guest of the public one only.
`MX-DEV-PUBLIC` holds one view per reader group (public, members,
publishers): each account sees a different views list. `MX-DEV-OPEN` is a
second public project with one view. `MX-DEV-ARCHIVED` is archived: root
and creators may delete it (it comes back at every seed).
Stack only, never production. Any other address gets an account at its first
sign-in. Details: [docs/auth.md](docs/auth.md) ("Roles").

When finished:

```sh
npm run stack:down     # stop the stack (data volumes are kept)
```

Develop outside docker, each in its own terminal (the map reads its assets from
https://api.mapx.org/s3 unless `VITE_MAPX_ASSET_BASE_URL` points at the API
proxy, `/s3` with `MAPX_S3_PROXY_BASE_URL` set; docs/map.md):

```sh
npm run dev                      # web app (Vite, hot reload), http://localhost:5173
cargo run -p mapx-api            # API on 127.0.0.1:3000 (MAPX_API_ADDR overrides);
                                 # restart it after Rust changes
```

## Check

```sh
npm run check          # quality gate; the last line must be "gate exit=0"
npm run check:data     # same, always including the legacy import test (~5 min)
npm run e2e            # Playwright e2e suite, headless (docs/e2e.md)
```

The e2e suite starts this checkout's Vite dev server by default;
`MAPX_E2E_BASE_URL=http://app.mapx.rs npm run e2e` tests the docker stack.

The legacy import test (light dump imported twice) runs only when the branch
touches data paths (`migrations/`, `crates/importer`, `crates/core`, `.sqlx/`,
`Cargo.lock`, `scripts/legacy-*`) or with `check:data`; it then needs the
stack and the restored fixture (`npm run stack:up && npm run legacy:restore`).

The gate runs SPDX headers, `cargo fmt`, `clippy -D warnings`, `cargo test`,
`cargo deny`, `npm ci`, typecheck and tests of `scripts/`, the npm licence
check, `npm audit`, web lint, typecheck, tests and build, the compose
config check (skipped without docker) and the e2e suite (skipped with an
explicit line when app.mapx.rs is unreachable). Advisory checks need network access.
After a change to npm dependencies, regenerate the third-party notices:
`node scripts/npm-licenses.mts --write`.

## Follow the work

- [TODO.md](TODO.md): milestones and open items, ticked when merged.
- [docs/decisions.md](docs/decisions.md): technical decisions, newest last.
- [docs/feature-inventory.md](docs/feature-inventory.md),
  [docs/legacy-schema.md](docs/legacy-schema.md): inventories of the legacy app.

## Resume an agent session

Start Claude Code in this folder and say `continue`. The agent follows the
work loop in [AGENTS.md](AGENTS.md): first open item of `TODO.md`, own
branch, tests first, screenshot against the design boards for UI work,
review, `npm run check` until `gate exit=0`, fast-forward merge, tick the
item.

Questions that block are added to `TODO.md` under "Questions" with a default,
and the agent moves on.
The agent asks before anything irreversible or outward (push, prod data,
the legacy stack, secrets).

## Reference material (git-ignored, read-only)

| Folder          | Content                                  |
|-----------------|------------------------------------------|
| `_mapx/`        | Legacy code base (reference only)        |
| `_mapx_doc/`    | Legacy documentation and screenshots     |
| `_design_ref/`  | UI grammar inspiration                   |
| `_legacy_data/` | Small PostgreSQL dump and user data      |
