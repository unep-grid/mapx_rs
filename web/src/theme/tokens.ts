// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The one Tailwind colour name of each theme key (docs/design.md, "Tokens").
 * A component colours itself only through these names, so the theme manager
 * can say what each key paints and a client theme restyles the whole interface.
 */
import type { UI_KEYS } from '@/mapx-style/css';

type UiKey = (typeof UI_KEYS)[number];

/** Theme key → its Tailwind name (`bg-*`, `text-*`, `border-*`…); null when the interface does not use it. */
export const UI_TOKENS: Readonly<Record<UiKey, string | null>> = {
  mx_ui_text: 'foreground',
  mx_ui_text_faded: 'muted-foreground',
  mx_ui_hidden: null,
  mx_ui_border: 'border',
  mx_ui_background: 'background',
  mx_ui_background_faded: 'muted',
  mx_ui_background_contrast: 'accent',
  mx_ui_background_accent: 'surface-accent',
  mx_ui_background_transparent: 'surface-transparent',
  mx_ui_shadow: null,
  mx_ui_link: 'primary',
  mx_ui_input_accent: 'ring',
  mx_ui_highlighter: 'highlight',
};

/**
 * Colours derived from a theme key (hover, pressed, a soft tint): mixes of
 * theme variables only, so they follow the theme.
 */
export const DERIVED_TOKENS = [
  'primary-hover',
  'primary-active',
  'primary-soft',
  'accent-hover',
  'accent-active',
  'destructive-hover',
  'destructive-active',
] as const;

/**
 * Colours not (yet) in the themes: messages and view types, as legacy
 * `mx_variables.css` (TODO.md, "Questions").
 */
export const FIXED_TOKENS = [
  'destructive',
  'destructive-foreground',
  'success',
  'warning',
  ...['vt', 'rt', 'gj', 'sm', 'cc'].flatMap((t) => [`view-${t}`, `view-${t}-on`]),
] as const;

/** Former synonyms: each named a key that already had a name. */
export const RETIRED_TOKENS = [
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'secondary-hover',
  'secondary-active',
  'accent-foreground',
  'faded',
  'input',
  'link',
  'link-soft',
  'brand',
  'surface-faded',
  'surface-contrast',
] as const;
