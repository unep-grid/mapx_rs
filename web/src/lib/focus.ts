// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Keyboard focus indicator shared by interactive controls: a solid outline
 * in the opaque ring token, offset onto the surrounding surface (contrast
 * checked at 3:1 in theme/contrast.ts). Outlines, unlike box-shadow rings,
 * stay visible in forced-colors mode.
 */
export const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/**
 * Highlighted item of a list in a popup (menu, select): Radix moves real
 * focus to it and marks it `data-highlighted`. Accent fill plus an inset ring
 * outline, so the item stays identifiable without the fill (ring is checked
 * against accent and popover). The transparent outline at rest turns visible
 * in forced-colors mode.
 */
export const itemHighlight = [
  'outline-hidden',
  'data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground',
  'data-[highlighted]:outline-2 data-[highlighted]:-outline-offset-2 data-[highlighted]:outline-ring',
].join(' ');
