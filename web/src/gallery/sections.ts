// SPDX-License-Identifier: GPL-3.0-or-later
// Inventory of the component gallery: sections and, per section, every state
// sample (`data-state-id`). Unit and e2e tests check that each theme column
// renders exactly this inventory. Plain TypeScript, also imported by e2e.

/** Component sections of the gallery, in display order. */
export const GALLERY_SECTIONS = [
  'Typography',
  'Map control',
  'Panel handle',
  'View item',
  'List button',
  'Feature popup',
  'Button',
  'Icon button',
  'Input',
  'Select',
  'Checkbox',
  'Switch',
  'Slider',
  'Tabs',
  'Badge',
  'Dialog',
  'Popover',
  'Tooltip',
  'Menu',
  'Toast',
  'Panel',
  'Splitter',
] as const;

export type SectionName = (typeof GALLERY_SECTIONS)[number];

/** Button variants (also used by the icon button). */
export const BUTTON_VARIANTS = [
  'default',
  'secondary',
  'destructive',
  'outline',
  'ghost',
  'link',
] as const;
/** Interaction states drawn for every button variant. */
export const INTERACTION_STATES = ['rest', 'hover', 'active', 'focus', 'disabled'] as const;
export const SIZES = ['sm', 'default', 'lg'] as const;

const grid = (prefix: string, rows: readonly string[], cols: readonly string[]): string[] =>
  rows.flatMap((r) => cols.map((c) => `${prefix}/${r}/${c}`));
const list = (prefix: string, items: readonly string[]): string[] =>
  items.map((i) => `${prefix}/${i}`);

/** Every state sample, by section. */
export const GALLERY_STATES: Readonly<Record<SectionName, readonly string[]>> = {
  Typography: list('type', [
    'title',
    'body',
    'control',
    'small',
    'attribution',
    'meta',
    'faded',
    'link',
    'scripts',
  ]),
  'Map control': list('map-control', ['rest', 'hover', 'focus', 'pressed', 'disabled', 'group']),
  'Panel handle': list('panel-handle', [
    'closed',
    'open',
    'hover',
    'focus',
    'count',
    'attached',
    'attached-above',
  ]),
  'View item': list('view-item', [
    'vt/off',
    'vt/on',
    'rt/off',
    'gj/off',
    'sm/off',
    'cc/off',
    'hover',
    'open',
  ]),
  'List button': list('list-button', ['rest', 'hover', 'focus', 'disabled', 'group']),
  'Feature popup': list('feature-popup', ['values']),
  Button: [...grid('button', BUTTON_VARIANTS, INTERACTION_STATES), ...list('button/size', SIZES)],
  'Icon button': [
    ...grid('icon-button', BUTTON_VARIANTS, INTERACTION_STATES),
    ...list('icon-button/size', SIZES),
  ],
  Input: list('input', [
    'empty',
    'filled',
    'focus',
    'disabled',
    'invalid',
    'invalid-focus',
    'file',
  ]),
  Select: list('select', [
    'placeholder',
    'value',
    'small',
    'focus',
    'disabled',
    'invalid',
    'open/label',
    'open/selected',
    'open/highlighted',
    'open/disabled',
    'open/separator',
  ]),
  Checkbox: list('checkbox', [
    'unchecked',
    'checked',
    'mixed',
    'focus',
    'disabled',
    'disabled-checked',
    'disabled-mixed',
    'invalid',
    'invalid-checked',
  ]),
  Switch: list('switch', ['off', 'on', 'focus', 'disabled-off', 'disabled-on', 'invalid']),
  Slider: list('slider', ['single', 'range', 'disabled', 'vertical', 'thumb-hover', 'thumb-focus']),
  Tabs: list('tabs', ['selected', 'rest', 'disabled', 'hover', 'focus', 'panel']),
  Badge: list('badge', [
    'default',
    'secondary',
    'destructive',
    'outline',
    'with-icon',
    'link',
    'link-hover',
    'link-focus',
  ]),
  Dialog: list('dialog', ['trigger', 'open', 'close-focus']),
  Popover: list('popover', ['trigger', 'open']),
  Tooltip: list('tooltip', ['trigger', 'shown']),
  Menu: list('menu', [
    'trigger',
    'open/label',
    'open/item',
    'open/highlighted',
    'open/disabled',
    'open/shortcut',
    'open/checkbox-checked',
    'open/radio-selected',
    'open/sub-trigger',
    'open/separator',
    'open/destructive',
  ]),
  Toast: list('toast', [
    'trigger',
    'default',
    'destructive',
    'with-action',
    'action-hover',
    'close-focus',
  ]),
  Panel: list('panel', [
    'static',
    'actions',
    'collapsible-open',
    'collapsible-closed',
    'toggle-focus',
  ]),
  Splitter: list('splitter', [
    'rest',
    'hover',
    'active',
    'focus',
    'min',
    'max',
    'buttons',
    'buttons-at-max',
  ]),
};

/** All state ids, flat. */
export const ALL_STATE_IDS: readonly string[] = Object.values(GALLERY_STATES).flat();
