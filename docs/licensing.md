# Licensing

MapX 2.0 is free software released under the **GNU General Public License,
version 3 or (at your option) any later version** (`GPL-3.0-or-later`). The
full text is in [`LICENSE`](../LICENSE).

## SPDX header policy

Every source file written for MapX 2.0 starts with an SPDX licence identifier,
in the comment syntax of its language, on the first line (or the first line
after a mandatory prologue such as a shebang or `<!doctype html>`):

| Files                                   | Header                                              |
|-----------------------------------------|-----------------------------------------------------|
| Rust, TypeScript, JavaScript            | `// SPDX-License-Identifier: GPL-3.0-or-later`      |
| CSS                                     | `/* SPDX-License-Identifier: GPL-3.0-or-later */`   |
| SQL                                     | `-- SPDX-License-Identifier: GPL-3.0-or-later`      |
| Shell, TOML, YAML, Dockerfile           | `# SPDX-License-Identifier: GPL-3.0-or-later`       |
| HTML, Markdown (when it is code)        | `<!-- SPDX-License-Identifier: GPL-3.0-or-later -->`|

Rules:

- No per-file copyright lines; authorship lives in git history.
- JSON and lock files cannot carry comments; their licence is declared by the
  package manifest (`Cargo.toml` `license`, `package.json` `license`).
- Third-party code comes through Cargo or npm and must use a licence
  compatible with GPL-3.0-or-later (see "Dependency checks" below).
- One exception to "no pasted code": **shadcn/ui registry components** in
  `web/src/components/ui/`. shadcn/ui is designed to be copied into the
  project; those files keep `// SPDX-License-Identifier: MIT`, a provenance
  line, and the upstream notice in `web/public/THIRD_PARTY_NOTICES.md`, shipped with the build.
  The hand-written part of that file lives in `scripts/third-party-head.md`.
- A second exception: the **MapX style** in `web/src/mapx-style/`, a
  TypeScript port of mapx-style (MIT, UNEP/GRID-Geneva, D-14). Its files keep
  `// SPDX-License-Identifier: MIT` and a provenance line; its JSON data and
  the licence text sit next to them in `NOTICE.md`, and the notice is shipped in
  `web/public/THIRD_PARTY_NOTICES.md`.
- Vendored assets (fonts, icons, data) keep their own licence, recorded next
  to them in a `LICENSE` or `NOTICE` file.
- Legacy MapX code (`_mapx/`) is reference only and is never copied, so it
  never needs a header here.

The gate (`scripts/check.sh`) fails when a tracked source, config or HTML file
lacks the exact header on its first line (second line after a shebang or
`<!doctype html>`).

## Dependency checks

Both run in the gate (`npm run check`); advisory data needs network access.

**Rust — `cargo deny --locked check`** with [`deny.toml`](../deny.toml):

- licences: allowlist of GPL-3.0-or-later compatible licences (MIT,
  Apache-2.0, BSD, 0BSD, ISC, Zlib, BSL-1.0, Unicode-3.0, MPL-2.0, CC0-1.0, …);
  anything else fails;
- advisories: every RustSec advisory and yanked crate fails; an accepted
  exception goes in `ignore` with its reason;
- sources: crates.io only; wildcard versions are refused.

**npm — `node scripts/npm-licenses.mts`** reads `package-lock.json`:

- every package must carry a licence from the allowlist in the script
  (`POLICY.prod`); build and test tools that never ship may also use
  `POLICY.devOnly` (CC-BY-4.0, the caniuse-lite browser data);
- one scoped exception (`POLICY.scoped`): the SIL Open Font License 1.1 is
  allowed only for packages named `@fontsource/*`, the self-hosted UI fonts
  (Noto Sans and its Arabic, Armenian, Bengali and SC families). The OFL
  allows bundling fonts with any software; they stay separate works under
  their own licence, listed in the notices. Any other OFL package fails;
- "production" is every package npm does not mark `dev`; a package whose
  code or CSS ends up in the bundle belongs in `dependencies` even when it
  works at build time (`tailwindcss`, `tw-animate-css` are imported by
  `web/src/index.css`);
- the lockfile licence must equal the `license` of the installed manifest;
  production packages must be installed;
- links and packages outside `node_modules` are allowed only for the
  declared workspaces;
- compound SPDX expressions: a flat `A OR B` needs one allowed branch, a flat
  `A AND B` needs all, every term must be a well-formed id; mixed or nested
  ones must be allowed verbatim;
- `web/public/THIRD_PARTY_NOTICES.md` is generated from the head file plus
  the licence and NOTICE files of every production package; the gate fails
  when it is stale. A production package that ships no licence file needs a
  reviewed text in `scripts/licence-texts/<name>.txt` (scope `/` written
  `__`), or the gate fails. Regenerate after any dependency change:
  `node scripts/npm-licenses.mts --write`.

**npm audit policy:** production dependencies (optional and peer included)
fail from `moderate`, the whole tree (build and test tools) fails from `high`.

Not covered yet: third-party notices for Rust crates linked into the API
binary (to add with the first release build).
