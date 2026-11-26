# MapX 2.0 — Plan

Single entry point for humans. Day-to-day work lives in the Backlog.md board
(`backlog browser`), technical choices in Backlog decisions (`backlog decision list`).

## 1. Goal

Port MapX to a **Rust API + React UI** with the same features and a close (not
pixel-perfect) look and feel, able to **load a legacy MapX database dump and
user data unchanged** — the data is the most precious asset (~50 GB in prod,
mostly small vectors; TB of zarr/pmtiles on S3).

Target: a working stack on

| Host               | Service                         |
|--------------------|---------------------------------|
| `app.mapx.rs`      | React app                       |
| `api.mapx.rs`      | Rust API                        |
| `search.mapx.rs`   | Meilisearch                     |
| `mail.mapx.rs`     | Mailpit (dev mail catcher)      |
| `traefik.mapx.rs`  | Traefik dashboard               |

The legacy dev stack (`*.mapx.localhost:8880`) stays untouched: it is the
behavioural reference, never modified or restarted from here.

## 2. Principles

Success means:

- **Clean stack**, one way to do each thing — no duplicate paths/modules.
- **Every feature re-implemented with a modern pattern.** Legacy code
  (`_mapx/`) is reference only: never copied, wrapped or run in the product.
- **Secure by construction**: SQL only through typed `sqlx` queries (no
  string-built SQL), hashed OTP / tokens, short-lived sessions, rate limits,
  secrets outside the repo.
- **Licence-clean and auditable**: GPL-3.0-or-later; every dependency checked
  (`cargo deny`, npm licence check); no code of unknown origin.
- **Fast and small**: async Rust, small binary, quick builds, easy to scale
  horizontally (stateless API).
- **HTTP first**; WebSocket only where concurrent editing happens (~5000 users,
  192 countries).
- **One UI grammar**: a components library (shadcn/ui style) composes every
  screen; the legacy UI and `_design_ref/` inspire, they do not dictate.
- **Quick hand-over**: one command to start the stack, one to check, one board.
- **Clean agent context**: no dumps or large outputs in context; scripts print
  summaries; compact after each task.

Failure means: messy code, shortcuts, direct copies of legacy logic, legacy
security issues ported (SQL injection, weak crypto), slow or unmaintainable
code, foreign code, overblown context.

## 3. Architecture

```
                 Traefik (*.mapx.rs)
     ┌──────────────┬───────┴──────┬──────────────┐
   app (React)   api (Rust)    Meilisearch      Mailpit
                   │
       ┌───────────┼───────────────┬──────────────────┐
  PostgreSQL+PostGIS   S3-compatible store   GeoServer (optional sidecar)
```

- **API** — Rust: axum, tokio, tower, sqlx. Serves everything MapX needs
  itself: auth, projects, views, sources, vector tiles from PostGIS, queries,
  uploads, downloads, search indexing.
- **App** — React + TypeScript + Vite, shadcn/ui (Radix + Tailwind), MapLibre GL,
  lucide icons, Tabulator (data grid), ECharts (charts; d3 for bespoke visuals).
- **GeoServer** — optional sidecar: the API periodically publishes selected
  views to it for OGC compliance and external consumers. MapX never depends on it.
- **Storage** — PostgreSQL/PostGIS for data; S3 for user files and large uploads.

Repo layout (created in M0):

```
crates/      api, core, importer, files (Rust workspace)
web/         React app
docker/      compose files, Traefik config
scripts/     check.sh (gate), data/migration scripts
backlog/     Backlog.md board: tasks, decisions, docs, milestones
_mapx/ _mapx_doc/ _design_ref/ _legacy_data/   references, git-ignored
```

## 4. Strategy: vertical slices

1. **Foundations first** (M0–M1): stack, gate, importer of the legacy dump.
2. Then **one feature = one slice = one Backlog task**:
   OpenAPI contract → Rust endpoint + tests → React screen → e2e test
   (Playwright; Mailpit API for OTP mails) → behaviour checked against the
   legacy doc (`_mapx_doc`) and legacy stack.

## 5. Milestones

| ID | Milestone                 | Scope                                                                                      |
|----|---------------------------|--------------------------------------------------------------------------------------------|
| M0 | Foundations               | Workspaces, docker stack on `*.mapx.rs`, gate script, README, feature inventory            |
| M1 | Data                      | Legacy schema inventory, new schema + idempotent importer, user_data → S3, validation report |
| M2 | Shell & design system     | Tokens, live theme switch without map reload, components library, map shell, views panel   |
| M3 | Auth & projects           | Email OTP login, sessions, roles, projects, members                                         |
| M4 | Read features             | Views, legends, vector tiles, filters, attribute table (read), metadata, search             |
| M5 | Authoring                 | Source upload, view/style editor, metadata edit, table join, vector edit (WebSocket)        |
| M6 | Stories, dashboards, tools| Story maps, dashboards, sharing manager, downloads, draw, area intersection, geocoder, SDK/static, GeoServer publisher |
| M7 | Hardening & handover      | Prod-scale rehearsal (50 GB), performance, security review, migration runbook               |

Tasks are created per milestone when it starts, from the feature inventory.

## 6. Definition of done (every task)

- Acceptance criteria checked in the task.
- Tests written first where possible; all tests green.
- Gate `scripts/check.sh` prints `gate exit=0` (fmt, clippy `-D warnings`,
  tests, `cargo deny`, npm lint/typecheck/licences).
- Reviewed by a second agent (and a human for decisions).
- Task notes + final summary written in Backlog; no stray TODOs.

## 7. Workflow

- Manager session picks the top **To Do** task of the current milestone.
- One git worktree + branch per task → coder agent → reviewer agent → gate →
  fast-forward merge to `main` → task **Done**.
- Choices go to Backlog **decisions**, not chat. Questions that block are
  recorded with a proposed default; work continues on something else.
- Ask a human before anything irreversible or outward (push, legacy stack,
  secrets, prod data).
- Commits: one-line Conventional Commits, no trailer.

## 8. Settled choices

See `backlog decision list`. Summary: vertical slices; React + shadcn/ui; Rust
axum + sqlx; Mailpit; GPL-3.0-or-later; clean-break schema + importer (no
Redis); GeoServer as optional OGC sidecar; Tabulator; ECharts (+ d3).

## 9. Open questions

- Local S3-compatible implementation (licence and maintenance check).
- From the feature inventory (TASK-5, backlog doc-1):
  - Custom code views and dashboard widgets run user-written JavaScript: keep them (sandboxed iframe), restrict them, or drop them?
  - `/get/sql` and `/get/query` accept client-sent SQL: confirm we drop them and that no SDK, dashboard or external consumer depends on them.
  - Map composer, spotlight, code share, issue reporter and OGC API Records are not in PLAN M6 scope: confirm placement in M6.
  - OGC API Records (`ogc_meta`, pycsw): implement natively in the API, delegate to the GeoServer sidecar, or drop?
  - URL mirror proxy for external WMS/WMTS: keep with an allowlist and SSRF guard, or require CORS-enabled sources?
  - GeoIP table and client usage logs: keep analytics, and which GeoIP source and licence fit the privacy policy?
  - GEMET thesaurus: import the legacy GEMET tables in M1, or query the EEA GEMET service live?
  - Translations: keep DB-editable dictionaries as in legacy, or ship static JSON bundles with the app?
  - Project deletion: keep the staged analyze/start/stop/commit flow, or use soft delete plus a background purge?
  - Progress and notifications (upload, download, join) were socket.io pushes: use SSE or polling, given WebSocket only for vector edit?
  - Large uploads: which resumable HTTP protocol (tus or S3 multipart) and what maximum file size?
  - Source types pmtiles, raster, image and document exist in `source/browser.js`: which are in the legacy dump and need rendering in M4?
  - SDK and URL parameters: must the new app stay API-compatible with existing external embeds?
  - Legacy user-key authentication (id + key, used by the SDK and API): keep an equivalent API token, or OTP sessions only?
  - Public search key (`/get/search/key`): keep exposing scoped Meilisearch keys to third parties?
  - User documentation (`_mapx_doc`): port it into the new app or a docs site, and in which format?
  - Legal pages (terms, privacy): who reviews and owns updated text for the new stack?
