# Project rules — MapX 2.0

Read `PLAN.md` first. Open work is in `TODO.md`; choices are in
`docs/decisions.md`.

## Work loop (on "continue")

1. Take the first open item of `TODO.md`.
2. Create a branch for it.
3. Write the code yourself, tests first. Agents (or Codex) only review;
   they never implement.
4. UI work: read the design boards named in the item (`_design_ref/`) before
   coding; when done, rebuild the app container and compare a screenshot of
   http://app.mapx.rs with those boards; fix visible gaps.
5. Review by Codex or a reviewer agent; fix findings.
6. Run `npm run check`; read the line `gate exit=<code>` itself and continue
   only on `gate exit=0`.
7. `git merge --ff-only` into `main`, delete the branch.
8. Tick the item in `TODO.md` with a one-line outcome and the commit.

Blocked on a choice: add it under "Questions" in `TODO.md` with a default,
move to the next item.

## Rules

- UI library only: before any UI work read `docs/ui-gallery.md` (live: `/gallery`). Screens
  are built only from its elements; never restyle, copy or re-implement one in a feature (a
  window, a button, a header button, a notice). A missing element goes into the library first,
  with its `*.gallery.tsx` entry, then into the feature. After formatting, regenerate the text
  with `npm run gallery:md -w web`.
- Design refresh: at the start of a session, after a context compaction, and
  every few UI items, re-read `docs/design.md` and the boards in `_design_ref/`
  (03, 04, 05 above all) and compare the live app with them before more UI
  work: drift builds up silently. Reading UI of a view goes in the view card
  (legend, description, action bar, settings). Every editor (view, style,
  code, dashboard, story…) and every large reading (tables, metadata) opens
  in its own window, built on the window component (draggable, resizable),
  never inline in the list. Windows are independent, as in a desktop app:
  several open at once, the one used comes to the front, the same item
  opened again focuses its window (legacy had one modal at a time: Shiny).
  Pickers of users, projects or sources search the server as you type and
  show the selection as removable chips: never a full list (thousands of
  users, hundreds of projects).
- Commits: one-line Conventional Commits, no body, no Co-Authored-By or any trailer.
- Legacy (`_mapx/`, `_mapx_doc/`) is reference only: never copy, wrap or run legacy code in the product.
- The interface follows `_design_ref/` (D-15); the map follows the MapX style in `web/src/mapx-style/` (D-14). Never invent a palette, style or asset hosting.
- SQL only through typed `sqlx` queries; never build SQL from strings.
- Nothing long or blocking on the browser main thread (the reason MapX left R): large data is parsed, cloned and stringified in workers, kept as Blobs, read lazily (light records first, the payload when needed).
- Read legacy code only from the local copy `_mapx/` (and docs from `_mapx_doc/`), never from `../mapx`; never modify or run either. The running legacy app (`*.mapx.localhost:8880`) may be looked at in a browser (screenshots, no changes); never touch its containers, secrets or env files; ask the user.
- Ask before anything irreversible or outward: prod data, deleting data.
- Context hygiene: never print dumps or large outputs; scripts output summaries; large data stays out of git.
- Formatting: prettier is pinned (exact version, `.prettierrc.json`, `.prettierignore`) and the
  gate checks it; format only with `npm run format` from the repo root (prettier reads
  `.prettierignore` from the folder it runs in; Rust: `cargo fmt`). Never run an unpinned
  `npx prettier`, another formatter, or other options.
- Shell: use absolute paths in commands (the shell resets to the repo root); never `cd` into or
  run anything in parent folders.
