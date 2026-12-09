# Project rules — MapX 2.0

Read `PLAN.md` first. Open work is in `TODO.md`; choices are in
`docs/decisions.md`.

## Work loop

1. Take the first open item of `TODO.md`.
2. Create a branch for it.
3. Write the code yourself, tests first. Agents (or Codex) only review;
   they never implement.
4. UI work: check `/gallery` (`web/src/gallery/` and `web/src/components/`)
   before coding; when done, rebuild/verify http://app.mapx.rs and
   http://app.mapx.rs/gallery to confirm visual consistency across themes.
5. Review by Codex or a reviewer agent; fix pertinent findings.
6. Run `npm run check`; read the line `gate exit=<code>` itself and continue
   only on `gate exit=0`.
7. `git merge --ff-only` into `main`, delete the branch.
8. Tick the item in `TODO.md` with a one-line outcome and the commit.

Blocked on a choice: add it under "Questions" in `TODO.md` with a default,
move to the next item.

## Rules

- UI oracle (`/gallery`): `http://app.mapx.rs/gallery` (`web/src/gallery/` and
  `web/src/components/`) is the single curated source of truth for every MapX UI
  component and theme (windows, dialogs, buttons, icon buttons, badges, progress
  bars, sliders, selects, forms, notifications, map controls, view items, and
  all 8 MapX themes). Screens are built only from these elements; never restyle,
  copy or re-implement one in a feature. If a component does not exist yet, add
  it to `web/src/components/` with a `*.gallery.tsx` entry first, then use it in
  the feature.
- Design principles: re-read `docs/design.md` and review `/gallery` regularly so
  drift never builds up. Reading UI of a view goes in the view card (legend,
  description, action bar, settings). Every editor (view, style, code,
  dashboard, story…) and every large reading (tables, metadata) opens in its own
  window, built on the window component (draggable, resizable), never inline in
  the list. Windows are independent, as in a desktop app: several open at once,
  the one used comes to the front, the same item opened again focuses its window
  (legacy had one modal at a time: Shiny). Pickers of users, projects or sources
  search the server as you type and show the selection as removable chips: never
  a full list (thousands of users, hundreds of projects).
- Commits: one-line Conventional Commits, no body, no Co-Authored-By or any trailer.
- Legacy (`_mapx/`, `_mapx_doc/`) is reference only: never copy, wrap or run legacy code in the product.
- The interface follows `/gallery` and the 8 MapX themes; the map follows the MapX style in `web/src/mapx-style/` (D-14). Never invent a palette, style or asset hosting.
- SQL only through typed `sqlx` queries; never build SQL from strings.
- Nothing long or blocking on the browser main thread: large data is parsed, cloned and stringified in workers, kept as Blobs, read lazily (light records first, the payload when needed).
- Read legacy code only from the local copy `_mapx/` (and docs from `_mapx_doc/`); never modify or run either there or on legacy mapx. The running legacy app (`*.mapx.localhost:8880`) may be looked at in a browser (screenshots, no changes); never touch its containers, secrets or env files; ask the user.
- Ask before anything irreversible or outward: prod data, deleting data.
- Context hygiene: never print dumps or large outputs; scripts output summaries; large data stays out of git.
- Formatting: prettier is pinned (exact version, `.prettierrc.json`, `.prettierignore`) and the
  gate checks it; format only with `npm run format` from the repo root (prettier reads
  `.prettierignore` from the folder it runs in; Rust: `cargo fmt`). Never run an unpinned
  `npx prettier`, another formatter, or other options.
- Shell: use absolute paths in commands (the shell resets to the repo root); never `cd` into or run anything in parent folders.
- Prefer `trash` cli command instead of `rm` to prevent data loss.
