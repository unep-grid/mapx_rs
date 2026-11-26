// SPDX-License-Identifier: GPL-3.0-or-later
// Feature popup (board 05, region 5): after a map click, one block per active
// view with the attributes of its features under the click, or "[ No value ]".
// Escape or a click with no active view closes it.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { FeaturePopup, type PopupBlock } from '@/components/feature-popup';
import { useI18n } from '@/i18n/context';
import { useMap } from '@/map/context';
import { indexViews } from '@/views/model';
import { viewLayerIds } from '@/views/map-layers';
import { useViews } from '@/views/store';

/** Attributes of a feature, without the internal view id of the placeholder layers. */
function attributes(properties: Record<string, unknown> | null | undefined): [string, string][] {
  return Object.entries(properties ?? {})
    .filter(([k]) => k !== 'id')
    .map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]);
}

export function FeatureInfo() {
  const { t, language } = useI18n();
  const map = useMap();
  const { views, active } = useViews();
  const activeIds = useSyncExternalStore(active.subscribe, active.getSnapshot);
  const [blocks, setBlocks] = useState<PopupBlock[] | null>(null);
  const titles = useMemo(() => new Map((views ? indexViews(views, language) : []).map((e) => [e.view.id, e.title])), [views, language]);

  useEffect(() => {
    if (!map) return;
    const onClick = (e: { point: { x: number; y: number } }) => {
      if (activeIds.length === 0) return setBlocks(null);
      setBlocks(
        activeIds.map((id) => {
          const [fill] = viewLayerIds(id);
          const hits = map.getLayer(fill) ? map.queryRenderedFeatures([e.point.x, e.point.y], { layers: [fill] }) : [];
          return { id, title: titles.get(id) ?? id, attributes: hits.flatMap((f) => attributes(f.properties)) };
        }),
      );
    };
    map.on('click', onClick);
    return () => void map.off('click', onClick);
  }, [map, activeIds, titles]);

  useEffect(() => {
    if (!blocks) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setBlocks(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [blocks]);

  if (!blocks) return null;
  return <FeaturePopup label={t('app_feature_info')} noValue={t('noValue')} blocks={blocks} className="pointer-events-auto" />;
}
