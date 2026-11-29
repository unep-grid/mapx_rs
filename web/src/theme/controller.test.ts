// SPDX-License-Identifier: GPL-3.0-or-later
import { getTheme } from '@/mapx-style/themes';

import {
  browserEnv,
  createThemeController,
  readPreference,
  STORAGE_KEY,
  type ThemeEnv,
} from './controller';

/** Minimal MediaQueryList stand-in whose `matches` the test can flip. */
function fakeMedia(initial: boolean) {
  const listeners = new Set<(e: { matches: boolean }) => void>();
  const media = {
    matches: initial,
    addEventListener: (_: 'change', l: (e: { matches: boolean }) => void) => void listeners.add(l),
    removeEventListener: (_: 'change', l: (e: { matches: boolean }) => void) =>
      void listeners.delete(l),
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
  it('follows the system with color_light / color_dark by default', () => {
    expect(setup().controller.getState()).toMatchObject({
      preference: 'system',
      id: 'color_light',
    });
    const { controller } = setup({ dark: true });
    expect(controller.getState()).toMatchObject({ preference: 'system', id: 'color_dark' });
    expect(controller.getState().theme).toBe(getTheme('color_dark'));
  });

  it('writes the theme attributes on the root on connect', () => {
    const { controller, root } = setup({ stored: 'water_dark' });
    const disconnect = controller.connect();
    expect(root.dataset.mxTheme).toBe('water_dark');
    expect(root.dataset.theme).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
    disconnect();
  });

  it('tracks the system only while following it', () => {
    const { controller, root, m } = setup();
    const disconnect = controller.connect();
    m.set(true);
    expect(root.dataset.mxTheme).toBe('color_dark');
    controller.setPreference('tree_light');
    m.set(false);
    expect(controller.getState().id).toBe('tree_light');
    disconnect();
    expect(m.listeners.size).toBe(0);
  });

  it('flips one flag with the map control toggles and persists the result', () => {
    const { controller, storage } = setup();
    const seen: string[] = [];
    controller.subscribe((s) => seen.push(s.id));
    controller.toggle('dark');
    controller.toggle('water');
    controller.toggle('tree');
    expect(seen).toEqual(['color_dark', 'tree_dark', 'classic_dark']);
    expect(storage.data.get(STORAGE_KEY)).toBe('classic_dark');
  });

  it('does not notify when nothing changes', () => {
    const { controller } = setup({ stored: 'color_light' });
    const listener = vi.fn();
    controller.subscribe(listener);
    controller.setPreference('color_light');
    expect(listener).not.toHaveBeenCalled();
  });

  it('reads old, unknown and blocked storage safely', () => {
    expect(readPreference(memoryStorage({ [STORAGE_KEY]: 'dark' }))).toBe('color_dark');
    expect(readPreference(memoryStorage({ [STORAGE_KEY]: 'light' }))).toBe('color_light');
    expect(readPreference(memoryStorage({ [STORAGE_KEY]: 'sepia' }))).toBe('system');
    for (const key of ['constructor', 'toString', '__proto__'])
      expect(readPreference(memoryStorage({ [STORAGE_KEY]: key }))).toBe('system');
    expect(
      readPreference({
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => undefined,
      }),
    ).toBe('system');
    expect(readPreference(null)).toBe('system');
  });

  it('keeps working when storage writes are blocked', () => {
    const env: ThemeEnv = {
      media: null,
      root: null,
      storage: {
        getItem: () => null,
        setItem: () => {
          throw new Error('quota');
        },
      },
    };
    const controller = createThemeController(env);
    controller.setPreference('water_light');
    expect(controller.getState().id).toBe('water_light');
  });

  it('builds an inert environment outside a browser', () => {
    expect(browserEnv().root).toBe(document.documentElement);
  });
});
