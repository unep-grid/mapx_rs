// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Keyboard focus indicator shared by interactive controls: a solid outline
 * in the opaque ring token, offset onto the surrounding surface (contrast
 * checked at 3:1 in theme/contrast.ts). Outlines, unlike box-shadow rings,
 * stay visible in forced-colors mode.
 */
export const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
