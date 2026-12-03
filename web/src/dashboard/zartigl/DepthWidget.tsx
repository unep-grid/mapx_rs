// SPDX-License-Identifier: GPL-3.0-or-later
// The depth widget of a 4D cube view: the level shown and the scale of the
// levels, the surface at the top. A layer whose deeper levels are not
// published yet shows its surface: the scale is then locked.
import { useState } from 'react';

import { DepthScale } from '@/components/depth-scale';
import { nearestIndex } from '@/components/timeline';
import { useI18n } from '@/i18n/context';

import { numberFormat } from '../../zartigl/format';
import type { WidgetProps } from '../widgets';
import { useLatest, useZartigl } from './use-zartigl';

export default function DepthWidget({ view }: WidgetProps) {
  const { t, language } = useI18n();
  const { handle, snapshot: s } = useZartigl(view.id);
  const [dragged, setDragged] = useState<number | null>(null);
  const ask = useLatest(async (depth: number) => {
    await handle?.update({ depth });
    setDragged((d) => (d === depth ? null : d));
  });
  const depth = s?.depth ?? null;
  if (!depth) return null;
  // The scale runs down from the surface, whatever the order of the axis.
  const levels = [...depth.values].sort((a, b) => Math.abs(a) - Math.abs(b));
  const current = dragged ?? depth.current ?? levels[0] ?? 0;
  const format = numberFormat(language, depth.units);
  const byMagnitude = levels.map((v) => Math.abs(v));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <p className="text-title text-foreground tabular-nums" aria-live="polite">
        {format(current)}
      </p>
      <DepthScale
        className="flex-1"
        values={levels}
        index={nearestIndex(byMagnitude, Math.abs(current))}
        onIndexChange={(i) => {
          const d = levels[i];
          if (d === undefined) return;
          setDragged(d);
          ask(d);
        }}
        format={format}
        label={t('app_zartigl_depth_shown')}
        disabled={depth.locked}
      />
    </div>
  );
}
