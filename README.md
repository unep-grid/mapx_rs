# MapX 2.0

Port of [MapX](https://www.mapx.org) to a Rust API and a React UI.
Licence: GPL-3.0-or-later ([docs/licensing.md](docs/licensing.md)).

- **Plan** (goals, architecture, milestones): [PLAN.md](PLAN.md)
- **Kanban, decisions, docs**: `backlog/` (Backlog.md)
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
| [Backlog.md](https://github.com/MrLesk/Backlog.md)        | 1.57+           | kanban, decisions, docs    |
| curl with `--aws-sigv4`                                   | 7.75+           | stack smoke test (S3)      |

```sh
cargo install --locked cargo-deny
npm install -g backlog.md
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
When finished:

```sh
npm run stack:down     # stop the stack (data volumes are kept)
```

Develop outside docker, each in its own terminal:

```sh
npm run basemap:fetch            # once: dev basemap and glyphs in web/public/basemap/ (docs/map.md)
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

```sh
backlog browser                      # kanban in the browser, http://localhost:6420
backlog board                        # kanban in the terminal
backlog task list --plain            # all tasks
backlog task view task-1 --plain     # one task with plan, notes, acceptance criteria
backlog milestone list               # progress per milestone
backlog decision list --plain        # technical decisions (ADR)
backlog doc list --plain             # documents (feature inventory, ...)
```

## Resume an agent session

Start Claude Code in this folder and say `continue`. The agent follows the
work loop in [AGENTS.md](AGENTS.md):

1. resume the task **In Progress**, else take the top **To Do** task of the
   current milestone whose dependencies are done and set it **In Progress**;
2. plan it in the task, work in its own git worktree and branch, tests first;
3. get a review by a second agent, fix, run `npm run check` until `gate exit=0`;
4. fast-forward merge into `main` and remove the worktree;
5. check the acceptance criteria, write the final summary, set the task
   **Done**, compact context before the next task.

Questions that block are recorded as **proposed** Backlog decisions with a
default (`backlog decision list --plain`), and the agent moves on to another
task; accept or edit the decision to unblock.
The agent asks before anything irreversible or outward (push, prod data,
the legacy stack, secrets).

## Reference material (git-ignored, read-only)

| Folder          | Content                                  |
|-----------------|------------------------------------------|
| `_mapx/`        | Legacy code base (reference only)        |
| `_mapx_doc/`    | Legacy documentation and screenshots     |
| `_design_ref/`  | UI grammar inspiration                   |
| `_legacy_data/` | Small PostgreSQL dump and user data      |
