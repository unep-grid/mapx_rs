// SPDX-License-Identifier: GPL-3.0-or-later
// Place and size of a floating window (components/floating-window.tsx).

export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Distance kept from the viewport edges, as the floating panels (board 05). */
const MARGIN = 15;

/**
 * `r` kept inside a viewport of `vw` × `vh`, at least `minW` × `minH`
 * unless the viewport is smaller: the window always fits, controls in view.
 */
export function clampRect(
  r: WindowRect,
  vw: number,
  vh: number,
  minWidth: number,
  minHeight: number,
): WindowRect {
  const minW = Math.min(minWidth, Math.max(0, vw - 2 * MARGIN));
  const minH = Math.min(minHeight, Math.max(0, vh - 2 * MARGIN));
  const width = Math.max(minW, Math.min(r.width, vw - 2 * MARGIN));
  const height = Math.max(minH, Math.min(r.height, vh - 2 * MARGIN));
  const x = Math.min(Math.max(MARGIN, r.x), Math.max(MARGIN, vw - MARGIN - width));
  const y = Math.min(Math.max(MARGIN, r.y), Math.max(MARGIN, vh - MARGIN - height));
  return { x, y, width, height };
}
