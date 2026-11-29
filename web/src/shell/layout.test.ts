// SPDX-License-Identifier: GPL-3.0-or-later
import {
  clampWidth,
  DEFAULT_LAYOUT,
  LAYOUT_KEY,
  PANEL_MAX,
  PANEL_MIN,
  readLayout,
  writeLayout,
} from './layout';

function memory(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[LAYOUT_KEY, initial]]);
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('shell layout', () => {
  it('defaults to the board: a 470 px open panel and shown controls', () => {
    expect(readLayout(null)).toEqual({
      panel: { width: 470, open: true },
      controls: { open: true },
    });
    expect(readLayout(memory())).toBe(DEFAULT_LAYOUT);
  });

  it('round-trips through storage', () => {
    const s = memory();
    const layout = { panel: { width: 520, open: false }, controls: { open: false } };
    writeLayout(s, layout);
    expect(readLayout(s)).toEqual(layout);
  });

  it('clamps widths and rejects junk, other versions and blocked storage', () => {
    expect(clampWidth(10)).toBe(PANEL_MIN);
    expect(clampWidth(5000)).toBe(PANEL_MAX);
    expect(clampWidth(Number.NaN)).toBe(470);
    expect(clampWidth(700, 500)).toBe(500);
    expect(
      readLayout(
        memory(
          JSON.stringify({
            version: 2,
            panel: { width: 9999, open: true },
            controls: { open: true },
          }),
        ),
      ).panel.width,
    ).toBe(PANEL_MAX);
    for (const raw of [
      '{',
      'null',
      '[]',
      JSON.stringify({ version: 1, left: {}, right: {} }),
      JSON.stringify({ version: 2, panel: { width: '1', open: true }, controls: { open: true } }),
    ]) {
      expect(readLayout(memory(raw))).toBe(DEFAULT_LAYOUT);
    }
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readLayout(blocked)).toBe(DEFAULT_LAYOUT);
    expect(() => writeLayout(blocked, DEFAULT_LAYOUT)).not.toThrow();
  });
});
