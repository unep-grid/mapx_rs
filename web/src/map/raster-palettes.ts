// SPDX-License-Identifier: GPL-3.0-or-later
// Palettes of hosted rasters (`vr`): those of `@fxi/zartigl` (one source of
// palettes for rasters and zartigl views; the vector auto style keeps
// palettes.ts). The engine is loaded on first use, not with the app.
import { useEffect, useState } from 'react';

import type { PaletteOption } from '@/components/palette-picker';

import type { CogStyle } from './cog-style';

type Engine = typeof import('@fxi/zartigl/engine');

let loading: Promise<Engine> | null = null;

/** The zartigl engine, loaded once. */
export const loadZartigl = (): Promise<Engine> => (loading ??= import('@fxi/zartigl/engine'));

/** The zartigl engine once loaded (null until then, or while not `enabled`). */
export function useZartigl(enabled = true): Engine | null {
  const [engine, setEngine] = useState<Engine | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void loadZartigl().then((e) => live && setEngine(() => e));
    return () => {
      live = false;
    };
  }, [enabled]);
  return engine;
}

/** Picker groups, in order: the first kind tag a palette carries. */
const KINDS = ['sequential', 'diverging', 'cyclic', 'rainbow', 'isoluminant', 'monochrome'];

const kindOf = (tags: readonly string[]) => KINDS.find((k) => tags.includes(k)) ?? 'other';

/** Palettes to offer, grouped by kind; `current` stays offered even if deprecated. */
export function rasterPaletteOptions(
  engine: Engine,
  groups: Record<string, string>,
  current?: string,
): PaletteOption[] {
  const all = engine.getPalettes({ includeDeprecated: true });
  const shown = all.filter((p) => !p.tags.includes('deprecated') || p.id === current);
  const order = (id: string) => {
    const k = KINDS.indexOf(kindOf(all.find((p) => p.id === id)?.tags ?? []));
    return k === -1 ? KINDS.length : k;
  };
  return shown
    .map((p, i) => ({ p, i }))
    .sort((a, b) => order(a.p.id) - order(b.p.id) || a.i - b.i)
    .map(({ p }) => {
      const kind = kindOf(p.tags);
      return { id: p.id, name: p.label, colors: p.colors, group: groups[kind] ?? kind };
    });
}

/** The CSS gradient of a style's ramp (reversed and faded as drawn). */
export function cogGradient(engine: Engine, s: CogStyle): string {
  const palette = engine.getPalettes({ includeDeprecated: true }).find((p) => p.id === s.palette);
  return engine.rampCss(palette?.colors ?? ['#000000', '#ffffff'], {
    reverse: s.reverse,
    ...(s.fade ? { alphaFade: { low: s.fade.low, high: s.fade.high } } : {}),
  });
}
