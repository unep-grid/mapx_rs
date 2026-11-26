// SPDX-License-Identifier: GPL-3.0-or-later
// Side panel sizes and collapsed state, per browser (localStorage
// `mapx:layout`, versioned). Anything unreadable falls back to the default.

export interface PanelLayout {
  /** Width in CSS pixels. */
  size: number;
  collapsed: boolean;
}

export interface Layout {
  left: PanelLayout;
  right: PanelLayout;
}

export type PanelSide = keyof Layout;

export const LAYOUT_KEY = 'mapx:layout';
const VERSION = 1;

export const PANEL_MIN = 240;
export const PANEL_MAX = 560;
const PANEL_DEFAULT = 320;

export const DEFAULT_LAYOUT: Layout = {
  left: { size: PANEL_DEFAULT, collapsed: false },
  right: { size: PANEL_DEFAULT, collapsed: false },
};

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/** Size within [PANEL_MIN, min(PANEL_MAX, max)], whole pixels. */
export function clampSize(size: number, max: number = PANEL_MAX): number {
  if (!Number.isFinite(size)) return PANEL_DEFAULT;
  const upper = Math.max(PANEL_MIN, Math.min(PANEL_MAX, max));
  return Math.round(Math.min(upper, Math.max(PANEL_MIN, size)));
}

function panel(value: unknown): PanelLayout | null {
  if (typeof value !== 'object' || value === null) return null;
  const { size, collapsed } = value as Record<string, unknown>;
  if (typeof size !== 'number' || !Number.isFinite(size) || typeof collapsed !== 'boolean') return null;
  return { size: clampSize(size), collapsed };
}

export function readLayout(storage: Storage | null): Layout {
  try {
    const raw = storage?.getItem(LAYOUT_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_LAYOUT;
    const { version, left, right } = parsed as Record<string, unknown>;
    const l = panel(left);
    const r = panel(right);
    return version === VERSION && l && r ? { left: l, right: r } : DEFAULT_LAYOUT;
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
