// SPDX-License-Identifier: GPL-3.0-or-later
// The MapX UI Catalog entry contract (docs/ui-catalog.md). One entry per
// library component, in a `*.catalog.tsx` file next to it: what it is for,
// when to use it and when not, its parts, variants, accessibility, tokens,
// the design decision behind it, and live examples. The catalog app renders
// the entries; the same entries generate docs/ui-catalog.md for people and
// agents. An example's code is read from its file between
// `// #region <example id>` and `// #endregion`: what is shown is what runs.
import type * as React from 'react';

/** Groups of the catalog, in display order. */
export const CATALOG_GROUPS = [
  'Foundations',
  'Map grammar',
  'Actions',
  'Windows',
  'Forms',
  'Feedback',
  'Overlays',
  'Layout',
] as const;
export type CatalogGroup = (typeof CATALOG_GROUPS)[number];

/**
 * stable: use it. migrating: the target grammar is decided, screens are
 * being moved (see `decision`). deprecated: do not use in new code.
 */
export type CatalogStatus = 'stable' | 'migrating' | 'deprecated';

export interface CatalogExample {
  /** Also the `// #region` name of its code in the entry file. */
  id: string;
  title: string;
  note?: string;
  render: () => React.ReactNode;
}

export interface CatalogEntry {
  /** URL and anchor id (`/catalog#<id>`). */
  id: string;
  name: string;
  group: CatalogGroup;
  status: CatalogStatus;
  /** The component's file, from `web/src/`. */
  file: string;
  /** Design board(s) of `_design_ref/` it follows. */
  board?: string;
  /** One sentence: what it is for. */
  purpose: string;
  /** When to use it. */
  use: readonly string[];
  /** When not, and what to use instead. */
  dontUse: readonly string[];
  anatomy?: readonly { part: string; role: string }[];
  variants?: readonly { name: string; when: string }[];
  a11y: readonly string[];
  /** Design tokens it reads (Tailwind theme names or --mx_ui_* variables). */
  tokens?: readonly string[];
  /** The choice made and why: what the team reviews. */
  decision: { choice: string; why: string };
  /** Every export of `file` this entry covers (the gate checks none is missing). */
  exports: readonly string[];
  examples: readonly CatalogExample[];
}

/** Typed identity: an entry file's default export. */
export const defineEntry = (entry: CatalogEntry): CatalogEntry => entry;
