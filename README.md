# MapX 2.0

Port of [MapX](https://www.mapx.org) to a Rust API and a React UI.
Licence: GPL-3.0-or-later ([docs/licensing.md](docs/licensing.md)).

- **Plan** (goals, architecture, milestones): [PLAN.md](PLAN.md)
- **Open work**: [TODO.md](TODO.md) · **Decisions**: [docs/decisions.md](docs/decisions.md)
- **Design system & UI oracle**: [docs/design.md](docs/design.md) · `/gallery`
- **Rules for agents**: [AGENTS.md](AGENTS.md)
- **Dev stack details**: [docs/stack.md](docs/stack.md) · **E2E tests**: [docs/e2e.md](docs/e2e.md)

## Prerequisites

| Tool                                                      | Version            | Used for                                    |
| --------------------------------------------------------- | ------------------ | ------------------------------------------- |
| [Node.js](https://nodejs.org)                             | `^24.15 \|\| >=26` | web app, scripts, gate                      |
| [Rust](https://rustup.rs)                                 | 1.92+              | API and importer                            |
| [cargo-deny](https://github.com/EmbarkStudios/cargo-deny) | 0.21+              | licence and advisory check                  |
| [Docker](https://docs.docker.com) with Compose v2         | recent             | dev stack / infra (`db`, `search`, `mail`, `s3`) |
| curl with `--aws-sigv4`                                   | 7.75+              | stack smoke test (S3)                       |
| [watchexec](https://watchexec.github.io) (optional)       | recent             | auto-reload Rust API in `npm run dev:api`   |

```sh
cargo install --locked cargo-deny
npm ci                               # install the web and script dependencies
npm run e2e:install                  # Playwright's Chromium for e2e tests (user cache, not the repo)
```

For the Docker stack (`*.mapx.rs`), add this line to `/etc/hosts`:

```
127.0.0.1 app.mapx.rs api.mapx.rs search.mapx.rs mail.mapx.rs traefik.mapx.rs
```

## Run

### Local dev outside Docker (recommended for coding)

Runs `db`, `search`, `mail` and `s3` in Docker, while the Rust API (`watchexec`)
and Vite run natively with live `[api]` / `[web]` logs and automatic reload:

```sh
npm run dev:server     # ensures Docker infra is up, then starts API + Vite
```

Open http://localhost:5173 (app) and http://localhost:5173/gallery (UI gallery).
Overrides in `docker/.env` (see `docker/.env.example`) are loaded automatically.
To run parts separately: `npm run dev:infra`, `npm run dev:api`, `npm run dev:web`.

### Full Docker stack

```sh
npm run stack:up       # build and start the full docker stack, wait for health checks
npm run stack:smoke    # one line per check; last line "smoke exit=<code>", 0 = healthy
npm run stack:down     # stop the stack (data volumes are kept)
```

Open http://app.mapx.rs (app), http://app.mapx.rs/gallery (UI gallery),
http://api.mapx.rs/health (API), http://mail.mapx.rs (caught mails).
Ports and services: [docs/stack.md](docs/stack.md).

### Dev accounts

There are no passwords: sign in with any address, then read the code at
http://mail.mapx.rs (Mailpit catches every mail; nothing leaves the machine).
`npm run stack:seed` creates the dev accounts (`admin@mapx.test` root,
`publisher@mapx.test`, `member@mapx.test`, `visitor@mapx.test`) and dev
projects (`MX-DEV-PUBLIC`, `MX-DEV-PRIVATE`, `MX-DEV-OPEN`, `MX-DEV-ARCHIVED`).
Any other `.test` address gets an account at first sign-in.
Details: [docs/auth.md](docs/auth.md) ("Roles").

## Scripts

### Development & build

| Script                   | What it does                                                               |
| ------------------------ | -------------------------------------------------------------------------- |
| `npm run dev:server`     | Start Docker infra (`db`, `search`, `mail`, `s3`) + local API & Vite logs  |
| `npm run dev:infra`      | Start only the Docker infra services (`db`, `search`, `mail`, `s3`)        |
| `npm run dev:api`        | Run `mapx-api` locally on `127.0.0.1:3000` with `watchexec` / `cargo-watch`|
| `npm run dev:web`        | Run Vite on `http://localhost:5173` proxying `/api` and `/s3` to local API |
| `npm run dev`            | Run Vite only (defaults to proxying `http://api.mapx.rs`)                  |
| `npm run gallery -w web` | Open the MapX UI component & theme gallery (`/gallery`)                    |
| `npm run tokens -w web`  | Regenerate `web/src/theme/themes.css` from `web/src/mapx-style/themes/`    |
| `npm run build`          | Release build of the Rust workspace and production build of `web`          |

### Docker stack

| Script                | What it does                                                |
| --------------------- | ----------------------------------------------------------- |
| `npm run stack:up`    | Build and start all Docker services and wait for health     |
| `npm run stack:down`  | Stop the Docker stack (keeps data volumes)                  |
| `npm run stack:smoke` | Run health and S3 smoke checks against the running stack    |
| `npm run stack:seed`  | Seed dev accounts and projects (idempotent, dev stack only) |

### Quality, formatting & tests

| Script                 | What it does                                                              |
| ---------------------- | ------------------------------------------------------------------------- |
| `npm run check`        | Full quality gate; must end with `gate exit=0`                            |
| `npm run check:data`   | Same gate, always including the legacy import test (~5 min)               |
| `npm run format`       | Format with pinned Prettier (respects `.prettierignore`)                  |
| `npm run format:check` | Check Prettier formatting without modifying files                         |
| `npm run e2e`          | Run Playwright e2e suite (accepts Playwright args after `--`)             |
| `npm run e2e:install`  | Install Playwright Chromium into user cache                               |

### Legacy data & i18n

| Script                   | What it does                                                |
| ------------------------ | ----------------------------------------------------------- |
| `npm run legacy:restore` | Restore `_legacy_data/` dump into the dev stack scratch DB  |
| `npm run legacy:inventory` | Inspect legacy schema against the restored dump           |
| `npm run legacy:files`   | Import legacy user files into local S3                      |
| `npm run i18n:import`    | Import translations into `web/src/i18n/locales/`            |

## Check

The quality gate (`npm run check`) runs SPDX headers, `cargo fmt`, Prettier,
`clippy -D warnings`, `cargo test`, `cargo deny`, `npm ci`, typecheck and tests
of `scripts/`, the npm licence check, `npm audit`, web lint/typecheck/tests/build,
the compose config check and the e2e suite (against this checkout's Vite dev
server by default; set `MAPX_E2E_BASE_URL=http://app.mapx.rs` to target the
Docker stack). Advisory checks need network access.
After changing npm dependencies, regenerate third-party notices with
`node scripts/npm-licenses.mts --write`.

## Agent workflow

Start an agent session in this folder and say `continue`. The agent follows the
work loop in [AGENTS.md](AGENTS.md): take the first open item of `TODO.md`,
create a branch, write tests first, verify `/gallery` and all 8 themes for UI
work, review, run `npm run check` until `gate exit=0`, fast-forward merge to
`main`, and tick the item.

## Reference material (git-ignored, read-only)

| Folder          | Content                             |
| --------------- | ----------------------------------- |
| `_mapx/`        | Legacy code base (reference only)   |
| `_mapx_doc/`    | Legacy documentation and screenshots|
| `_design_ref/`  | UI grammar inspiration              |
| `_legacy_data/` | Small PostgreSQL dump and user data |
