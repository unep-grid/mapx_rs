// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Theme state outside React: preference (light | dark | system), persisted
 * per browser, applied as `data-theme` on <html>. Switching only flips the
 * attribute (CSS variables cascade) and notifies subscribers, so the map and
 * charts restyle from `state.tokens` without any reload.
 */
import { type ThemeName, type ThemeTokens, themes as builtInThemes, type Themes } from './tokens';

export const preferences = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof preferences)[number];

export const STORAGE_KEY = 'mapx:theme';

export interface ThemeState {
  preference: ThemePreference;
  /** Effective theme after resolving `system`. */
  theme: ThemeName;
  /** Resolved token values of the effective theme, for map and charts. */
  tokens: ThemeTokens;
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
  /** Element receiving `data-theme`; null to skip DOM updates. */
  root: HTMLElement | null;
}

export interface ThemeController {
  getState(): ThemeState;
  /** Fixed snapshot for server rendering and hydration: system, light. */
  getServerState(): ThemeState;
  setPreference(preference: ThemePreference): void;
  /** Listen to theme changes; returns the unsubscribe function. */
  subscribe(listener: (state: ThemeState) => void): () => void;
  /** Apply the theme to the root and track the system; returns disconnect. */
  connect(): () => void;
}

const isPreference = (v: unknown): v is ThemePreference => preferences.includes(v as ThemePreference);

/** The real browser environment, tolerant of blocked storage; inert outside a browser. */
export function browserEnv(): ThemeEnv {
  if (typeof window === 'undefined' || typeof document === 'undefined') return { storage: null, media: null, root: null };
  let storage: ThemeEnv['storage'];
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  return { storage, media, root: document.documentElement };
}

export function createThemeController(env: ThemeEnv = browserEnv(), themes: Themes = builtInThemes): ThemeController {
  const listeners = new Set<(state: ThemeState) => void>();

  const read = (): ThemePreference => {
    try {
      const v = env.storage?.getItem(STORAGE_KEY);
      return isPreference(v) ? v : 'system';
    } catch {
      return 'system';
    }
  };

  const resolve = (preference: ThemePreference): ThemeState => {
    const theme: ThemeName = preference === 'system' ? (env.media?.matches ? 'dark' : 'light') : preference;
    return { preference, theme, tokens: themes[theme] };
  };

  let state = resolve(read());
  const serverState: ThemeState = { preference: 'system', theme: 'light', tokens: themes.light };

  const apply = () => {
    if (!env.root) return;
    env.root.dataset.theme = state.theme;
    env.root.style.colorScheme = state.theme;
  };

  const update = (next: ThemeState) => {
    if (next.preference === state.preference && next.theme === state.theme) return;
    state = next;
    apply();
    for (const l of listeners) l(state);
  };

  const onSystemChange = () => {
    if (state.preference === 'system') update(resolve('system'));
  };

  return {
    getState: () => state,
    getServerState: () => serverState,
    setPreference(preference) {
      try {
        env.storage?.setItem(STORAGE_KEY, preference);
      } catch {
        // Storage blocked (private mode, policy): the choice lasts for the page.
      }
      update(resolve(preference));
    },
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
