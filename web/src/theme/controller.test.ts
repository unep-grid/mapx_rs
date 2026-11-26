// SPDX-License-Identifier: GPL-3.0-or-later
import { browserEnv, createThemeController, STORAGE_KEY, type ThemeEnv } from './controller';
import { themes } from './tokens';

/** Minimal MediaQueryList stand-in whose `matches` the test can flip. */
function fakeMedia(initial: boolean) {
  const listeners = new Set<(e: { matches: boolean }) => void>();
  const media = {
    matches: initial,
    addEventListener: (_: 'change', l: (e: { matches: boolean }) => void) => listeners.add(l),
    removeEventListener: (_: 'change', l: (e: { matches: boolean }) => void) => listeners.delete(l),
  };
  return {
    media,
    listeners,
    set(matches: boolean) {
      media.matches = matches;
      for (const l of listeners) l({ matches });
    },
  };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

function setup(opts: { dark?: boolean; stored?: string } = {}) {
  const m = fakeMedia(opts.dark ?? false);
  const storage = memoryStorage(opts.stored ? { [STORAGE_KEY]: opts.stored } : {});
  const root = document.createElement('html');
  const env: ThemeEnv = { media: m.media, storage, root };
  return { m, storage, root, controller: createThemeController(env) };
}

describe('theme controller', () => {
  it('follows the system preference by default', () => {
    const { controller } = setup({ dark: true });
    expect(controller.getState()).toMatchObject({ preference: 'system', theme: 'dark' });
    expect(controller.getState().tokens).toBe(themes.dark);
  });

  it('applies the theme to the root element on connect', () => {
    const { controller, root } = setup();
    const disconnect = controller.connect();
    expect(root.dataset.theme).toBe('light');
    expect(root.style.colorScheme).toBe('light');
    disconnect();
  });

  it('tracks system changes while connected and following the system', () => {
    const { controller, root, m } = setup();
    const disconnect = controller.connect();
    m.set(true);
    expect(controller.getState().theme).toBe('dark');
    expect(root.dataset.theme).toBe('dark');
    disconnect();
    expect(m.listeners.size).toBe(0);
  });

  it('ignores system changes when a theme is chosen', () => {
    const { controller, m } = setup();
    const disconnect = controller.connect();
    controller.setPreference('light');
    m.set(true);
    expect(controller.getState().theme).toBe('light');
    disconnect();
  });

  it('persists the choice and restores it', () => {
    const { controller, storage } = setup();
    controller.setPreference('dark');
    expect(storage.data.get(STORAGE_KEY)).toBe('dark');
    const again = createThemeController({ storage, media: fakeMedia(false).media, root: null });
    expect(again.getState()).toMatchObject({ preference: 'dark', theme: 'dark' });
  });

  it('ignores an invalid stored value', () => {
    const { controller } = setup({ stored: 'sepia' });
    expect(controller.getState().preference).toBe('system');
  });

  it('survives storage that throws and a missing matchMedia', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const controller = createThemeController({ storage: throwing, media: null, root: null });
    expect(controller.getState()).toMatchObject({ preference: 'system', theme: 'light' });
    expect(() => controller.setPreference('dark')).not.toThrow();
    expect(controller.getState().theme).toBe('dark');
  });

  it('notifies subscribers with the new tokens, in place', () => {
    const { controller, root } = setup();
    const disconnect = controller.connect();
    const seen: string[] = [];
    const unsubscribe = controller.subscribe((s) => seen.push(`${s.theme}:${s.tokens.map.water}`));
    controller.setPreference('dark');
    controller.setPreference('dark');
    controller.setPreference('system');
    unsubscribe();
    controller.setPreference('dark');
    expect(seen).toEqual([`dark:${themes.dark.map.water}`, `light:${themes.light.map.water}`]);
    expect(root.dataset.theme).toBe('dark');
    disconnect();
  });

  it('keeps a stable snapshot between changes', () => {
    const { controller } = setup();
    const a = controller.getState();
    expect(controller.getState()).toBe(a);
    controller.setPreference('dark');
    expect(controller.getState()).not.toBe(a);
  });

  it('resolves tokens from the themes it is given', () => {
    const custom = { ...themes, dark: { ...themes.dark, map: { ...themes.dark.map, water: '#000080' as const } } };
    const controller = createThemeController({ storage: null, media: fakeMedia(true).media, root: null }, custom);
    expect(controller.getState().tokens.map.water).toBe('#000080');
  });
});

describe('outside a browser', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('builds an inert environment when window is absent', () => {
    vi.stubGlobal('window', undefined);
    expect(browserEnv()).toEqual({ storage: null, media: null, root: null });
    const controller = createThemeController();
    expect(controller.getState()).toMatchObject({ preference: 'system', theme: 'light' });
  });

  it('serves a deterministic server snapshot', () => {
    const { controller } = setup({ dark: true, stored: 'dark' });
    const server = controller.getServerState();
    expect(server).toEqual({ preference: 'system', theme: 'light', tokens: themes.light });
    expect(controller.getServerState()).toBe(server);
  });
});
