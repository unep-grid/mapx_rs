// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Theme state outside React. The preference is one of the eight MapX themes
 * (web/src/mapx-style/themes) or `system` (color_light / color_dark after
 * the OS), persisted per browser. Applying a theme only sets attributes on
 * <html>: `data-mx-theme` selects its `--mx_ui_*` block in themes.css,
 * `data-theme` (light | dark) drives the `dark:` variant. Subscribers (the
 * map) restyle in place: no reload. The dark / vegetation / water toggles of
 * the map controls flip one flag of the current theme (board 06).
 */
import {
  getTheme,
  isThemeId,
  type Theme,
  type ThemeFlags,
  type ThemeId,
  THEME_IDS,
  toggleTheme,
} from '@/mapx-style/themes';

import { SYSTEM_DARK, SYSTEM_LIGHT } from './theme-css';

export const preferences = ['system', ...THEME_IDS] as const;
export type ThemePreference = (typeof preferences)[number];

export const STORAGE_KEY = 'mapx:theme';

/** Values stored by the first M2 build (light / dark palette), matched exactly. */
const legacyPreference = (v: string): ThemeId | null =>
  v === 'light' ? SYSTEM_LIGHT : v === 'dark' ? SYSTEM_DARK : null;

export interface ThemeState {
  preference: ThemePreference;
  /** Effective theme after resolving `system`. */
  id: ThemeId;
  theme: Theme;
}

/** The part of `MediaQueryList` the controller uses. */
export interface DarkQuery {
  matches: boolean;
  addEventListener(type: 'change', listener: (e: { matches: boolean }) => void): void;
  removeEventListener(type: 'change', listener: (e: { matches: boolean }) => void): void;
}

export interface ThemeEnv {
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** `(prefers-color-scheme: dark)`; null when unsupported. */
  media: DarkQuery | null;
  /** Element receiving the theme attributes; null to skip DOM updates. */
  root: HTMLElement | null;
}

export interface ThemeController {
  getState(): ThemeState;
  /** Fixed snapshot for server rendering and hydration. */
  getServerState(): ThemeState;
  setPreference(preference: ThemePreference): void;
  /** Flip the dark, vegetation (tree) or water flag of the current theme. */
  toggle(flag: keyof ThemeFlags): void;
  /** Listen to theme changes; returns the unsubscribe function. */
  subscribe(listener: (state: ThemeState) => void): () => void;
  /** Apply the theme to the root and track the system; returns disconnect. */
  connect(): () => void;
}

export const isPreference = (v: unknown): v is ThemePreference => v === 'system' || isThemeId(v);

/** The stored preference, tolerant of old values, junk and blocked storage. */
export function readPreference(storage: ThemeEnv['storage']): ThemePreference {
  try {
    const v = storage?.getItem(STORAGE_KEY) ?? null;
    if (v === null) return 'system';
    return legacyPreference(v) ?? (isPreference(v) ? v : 'system');
  } catch {
    return 'system';
  }
}

/** Writes the theme attributes on an element (the root, or a scoped region). */
export function applyThemeAttributes(el: HTMLElement, theme: Theme): void {
  el.dataset.mxTheme = theme.id;
  el.dataset.theme = theme.dark ? 'dark' : 'light';
  el.style.colorScheme = theme.dark ? 'dark' : 'light';
}

/** The real browser environment, tolerant of blocked storage; inert outside a browser. */
export function browserEnv(): ThemeEnv {
  if (typeof window === 'undefined' || typeof document === 'undefined')
    return { storage: null, media: null, root: null };
  let storage: ThemeEnv['storage'];
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  const media =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
  return { storage, media, root: document.documentElement };
}

export function createThemeController(env: ThemeEnv = browserEnv()): ThemeController {
  const listeners = new Set<(state: ThemeState) => void>();

  const resolve = (preference: ThemePreference): ThemeState => {
    const id: ThemeId =
      preference === 'system' ? (env.media?.matches ? SYSTEM_DARK : SYSTEM_LIGHT) : preference;
    return { preference, id, theme: getTheme(id) };
  };

  let state = resolve(readPreference(env.storage));
  const serverState = resolve('system');

  const apply = () => {
    if (env.root) applyThemeAttributes(env.root, state.theme);
  };

  const update = (next: ThemeState) => {
    if (next.preference === state.preference && next.id === state.id) return;
    state = next;
    apply();
    for (const l of listeners) l(state);
  };

  const onSystemChange = () => {
    if (state.preference === 'system') update(resolve('system'));
  };

  const setPreference = (preference: ThemePreference) => {
    try {
      env.storage?.setItem(STORAGE_KEY, preference);
    } catch {
      // Storage blocked (private mode, policy): the choice lasts for the page.
    }
    update(resolve(preference));
  };

  return {
    getState: () => state,
    getServerState: () => serverState,
    setPreference,
    toggle: (flag) => setPreference(toggleTheme(state.id, flag)),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    connect() {
      // The system may have changed while disconnected.
      update(resolve(state.preference));
      apply();
      env.media?.addEventListener('change', onSystemChange);
      return () => env.media?.removeEventListener('change', onSystemChange);
    },
  };
}
