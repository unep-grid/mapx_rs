// SPDX-License-Identifier: GPL-3.0-or-later
import { clampSize, DEFAULT_LAYOUT, LAYOUT_KEY, PANEL_MAX, PANEL_MIN, readLayout, writeLayout } from './layout';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

const throwing = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

describe('layout storage', () => {
  it('defaults when nothing is stored or storage is unavailable', () => {
    expect(readLayout(memoryStorage())).toEqual(DEFAULT_LAYOUT);
    expect(readLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(readLayout(throwing)).toEqual(DEFAULT_LAYOUT);
  });

  it('round-trips sizes and collapsed state under a versioned key', () => {
    const storage = memoryStorage();
    const layout = { left: { size: 400, collapsed: true }, right: { size: 300, collapsed: false } };
    writeLayout(storage, layout);
    expect(JSON.parse(storage.data.get(LAYOUT_KEY) ?? '')).toEqual({ version: 1, ...layout });
    expect(readLayout(storage)).toEqual(layout);
  });

  it('ignores write failures', () => {
    expect(() => writeLayout(throwing, DEFAULT_LAYOUT)).not.toThrow();
    expect(() => writeLayout(null, DEFAULT_LAYOUT)).not.toThrow();
  });

  it.each([
    'not json',
    '[]',
    'null',
    '{"version":2,"left":{"size":300,"collapsed":false},"right":{"size":300,"collapsed":false}}',
    '{"version":1}',
    '{"version":1,"left":{"size":"300","collapsed":false},"right":{"size":300,"collapsed":false}}',
    '{"version":1,"left":{"size":300,"collapsed":"no"},"right":{"size":300,"collapsed":false}}',
    '{"version":1,"left":{"size":null,"collapsed":false},"right":{"size":300,"collapsed":false}}',
  ])('falls back to the default for %s', (raw) => {
    expect(readLayout(memoryStorage({ [LAYOUT_KEY]: raw }))).toEqual(DEFAULT_LAYOUT);
  });

  it('clamps stored sizes into the allowed range', () => {
    const raw = JSON.stringify({ version: 1, left: { size: 10, collapsed: false }, right: { size: 99999, collapsed: true } });
    expect(readLayout(memoryStorage({ [LAYOUT_KEY]: raw }))).toEqual({
      left: { size: PANEL_MIN, collapsed: false },
      right: { size: PANEL_MAX, collapsed: true },
    });
  });
});

describe('clampSize', () => {
  it('keeps a size between the minimum and the maximum, rounded to a pixel', () => {
    expect(clampSize(100)).toBe(PANEL_MIN);
    expect(clampSize(10_000)).toBe(PANEL_MAX);
    expect(clampSize(321.6)).toBe(322);
    expect(clampSize(Number.NaN)).toBe(DEFAULT_LAYOUT.left.size);
  });

  it('lowers the maximum on small viewports, never below the minimum', () => {
    expect(clampSize(500, 400)).toBe(400);
    expect(clampSize(500, 100)).toBe(PANEL_MIN);
  });
});
