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
  compatible with GPL-3.0-or-later. The dependency licence checks
  (`cargo deny`, npm licence check) are part of the full gate (TASK-3).
- One exception to "no pasted code": **shadcn/ui registry components** in
  `web/src/components/ui/`. shadcn/ui is designed to be copied into the
  project; those files keep `// SPDX-License-Identifier: MIT`, a provenance
  line, and the upstream notice in `web/public/THIRD_PARTY_NOTICES.md`, shipped with the build.
- Vendored assets (fonts, icons, data) keep their own licence, recorded next
  to them in a `LICENSE` or `NOTICE` file.
- Legacy MapX code (`_mapx/`) is reference only and is never copied, so it
  never needs a header here.

The gate (`scripts/check.sh`) fails when a tracked source, config or HTML file
lacks the exact header on its first line (second line after a shebang or
`<!doctype html>`).
