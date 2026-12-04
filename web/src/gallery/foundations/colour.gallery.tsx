// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';

/** One row per theme key and its one Tailwind name (theme/tokens.ts), then the fixed colours. */
const SWATCHES: [string, string, string][] = [
  ['bg-foreground', 'foreground', '--mx_ui_text: text, icons'],
  [
    'bg-muted-foreground',
    'muted-foreground',
    '--mx_ui_text_faded: labels, hints, checkbox outline',
  ],
  ['bg-border', 'border', '--mx_ui_border: separators, button and field borders'],
  ['bg-background', 'background', '--mx_ui_background: surfaces, cards, windows, menus'],
  ['bg-muted', 'muted', '--mx_ui_background_faded: the quiet ground, groups, chips'],
  ['bg-accent', 'accent', '--mx_ui_background_contrast: hover, pressed'],
  ['bg-surface-accent', 'surface-accent', '--mx_ui_background_accent: not used yet'],
  ['bg-surface-transparent', 'surface-transparent', '--mx_ui_background_transparent: over the map'],
  ['bg-primary', 'primary', '--mx_ui_link: links, the main action'],
  ['bg-ring', 'ring', '--mx_ui_input_accent: focus, checked, pressed'],
  ['bg-highlight', 'highlight', '--mx_ui_highlighter: a found or flashed item'],
  ['bg-destructive', 'destructive', '--mx_ui_message_danger (fixed): errors, delete'],
  ['bg-success', 'success', '--mx_ui_message_success (fixed)'],
  ['bg-warning', 'warning', '--mx_ui_message_warning (fixed)'],
  ['bg-view-vt', 'view-vt', 'Vector view ring (fixed)'],
  ['bg-view-rt', 'view-rt', 'Raster view ring (fixed)'],
  ['bg-view-sm', 'view-sm', 'Story map ring (fixed)'],
  ['bg-view-cc', 'view-cc', 'Custom code ring (fixed)'],
];

export default defineEntry({
  id: 'colour',
  name: 'Colour',
  group: 'Foundations',
  status: 'stable',
  file: 'index.css',
  board: '01, 06',
  purpose: 'The MapX theme colours, by role: never a hex value in a component.',
  use: [
    'Tailwind theme names (bg-background, text-muted-foreground, border-border, ring…) mapped to --mx_ui_* in index.css.',
  ],
  dontUse: [
    'Hex or rgb values, Tailwind palette classes: the tokens-only test fails.',
    'A new colour: themes come from @unep-grid/mapx-style (D-14, D-15).',
  ],
  a11y: [
    'Every theme (colour, classic, tree, water; light and dark) maps the same roles.',
    'Contrast of faded text is a known gap (deferred).',
  ],
  tokens: ['--mx_ui_*', '--color-* (index.css @theme)'],
  decision: {
    choice: 'Roles, not colours: components name a role, themes fill it.',
    why: 'Eight MapX themes switch at run time; a hard-coded colour breaks seven of them.',
  },
  exports: [],
  examples: [
    {
      id: 'roles',
      title: 'Roles of the current theme',
      render: () => (
        // #region roles
        <ul className="grid gap-2 sm:grid-cols-2">
          {SWATCHES.map(([cls, name, role]) => (
            <li key={name} className="flex items-center gap-3">
              <span aria-hidden="true" className={`size-8 shrink-0 rounded-md border ${cls}`} />
              <span className="flex flex-col">
                <span className="font-mono text-small">{name}</span>
                <span className="text-meta text-muted-foreground">{role}</span>
              </span>
            </li>
          ))}
        </ul>
        // #endregion
      ),
    },
  ],
});
