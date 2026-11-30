// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';

const SWATCHES: [string, string, string][] = [
  ['bg-background', 'background', '--mx_ui_background: surfaces, cards, windows'],
  ['bg-muted', 'muted', '--mx_ui_background_faded: the quiet ground, groups'],
  ['bg-surface-contrast', 'surface-contrast', '--mx_ui_background_contrast: hover, chips'],
  ['bg-foreground', 'foreground', '--mx_ui_text: text'],
  ['bg-muted-foreground', 'muted-foreground', '--mx_ui_text_faded: labels, hints'],
  ['bg-ring', 'ring / link', '--mx_ui_input_accent, --mx_ui_link: focus, links, the main action'],
  ['bg-destructive', 'destructive', '--mx_ui_message_danger: errors, delete'],
  ['bg-success', 'success', '--mx_ui_message_success'],
  ['bg-warning', 'warning', '--mx_ui_message_warning'],
  ['bg-view-vt', 'view-vt', 'Vector view ring'],
  ['bg-view-rt', 'view-rt', 'Raster view ring'],
  ['bg-view-sm', 'view-sm', 'Story map ring'],
  ['bg-view-cc', 'view-cc', 'Custom code ring'],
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
    'Tailwind theme names (bg-background, text-muted-foreground, border-input, ring…) mapped to --mx_ui_* in index.css.',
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
