// SPDX-License-Identifier: GPL-3.0-or-later
// Shell layout per browser (localStorage `mapx:layout`, versioned): the side
// panel width and open state, and whether the map controls are shown (board
// 05). Anything unreadable, or an older version, falls back to the default.

export interface Layout {
  panel: { width: number; open: boolean };
  controls: { open: boolean };
}

export const LAYOUT_KEY = 'mapx:layout';
const VERSION = 2;

/** Side panel width: 470 px on the board, user-resizable within these bounds. */
export const PANEL_MIN = 320;
export const PANEL_MAX = 720;
export const PANEL_DEFAULT = 470;

export const DEFAULT_LAYOUT: Layout = {
  panel: { width: PANEL_DEFAULT, open: true },
  controls: { open: true },
};

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/** Width within [PANEL_MIN, min(PANEL_MAX, max)], whole pixels. */
export function clampWidth(width: number, max: number = PANEL_MAX): number {
  if (!Number.isFinite(width)) return PANEL_DEFAULT;
  const upper = Math.max(PANEL_MIN, Math.min(PANEL_MAX, max));
  return Math.round(Math.min(upper, Math.max(PANEL_MIN, width)));
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function readLayout(storage: Storage | null): Layout {
  try {
    const raw = storage?.getItem(LAYOUT_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== VERSION) return DEFAULT_LAYOUT;
    const { panel, controls } = parsed;
    if (!isRecord(panel) || !isRecord(controls)) return DEFAULT_LAYOUT;
    if (
      typeof panel.width !== 'number' ||
      typeof panel.open !== 'boolean' ||
      typeof controls.open !== 'boolean'
    )
      return DEFAULT_LAYOUT;
    return {
      panel: { width: clampWidth(panel.width), open: panel.open },
      controls: { open: controls.open },
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function writeLayout(storage: Storage | null, layout: Layout): void {
  try {
    storage?.setItem(LAYOUT_KEY, JSON.stringify({ version: VERSION, ...layout }));
  } catch {
    // Storage blocked or full: the layout lasts for the page.
  }
}

/** window.localStorage, or null when the browser blocks it. */
export function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}
