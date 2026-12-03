// SPDX-License-Identifier: GPL-3.0-or-later
// Feature popup (board 05, region 5): one block per active view with the
// attributes of its features at the inspected point, or "[ No value ]".
// A point is inspected by a map click, or with Enter on the focused map (its
// centre), so keyboard users can inspect too. The blocks follow the active
// views and the language live; the popup closes on Escape or when no view
// is active.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { FeaturePopup } from '@/components/feature-popup';
import { useI18n } from '@/i18n/context';
import { useMap } from '@/map/context';
import { isPicking } from '@/map/pick';
import { indexViews } from '@/views/model';
import { useViews } from '@/views/store';

import { inspect, type Point } from './inspect';

export function FeatureInfo() {
  const { t, language } = useI18n();
  const map = useMap();
  const { views, active } = useViews();
  const activeIds = useSyncExternalStore(active.subscribe, active.getSnapshot);
  const [point, setPoint] = useState<Point | null>(null);
  const titles = useMemo(
    () => new Map((views ? indexViews(views, language) : []).map((e) => [e.view.id, e.title])),
    [views, language],
  );

  useEffect(() => {
    if (!map) return;
    // A click that gives a widget its point (map/pick.ts) inspects nothing.
    const onClick = (e: { point: { x: number; y: number } }) => {
      if (!isPicking()) setPoint([e.point.x, e.point.y]);
    };
    const canvas = map.getCanvas();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || isPicking()) return;
      setPoint([canvas.clientWidth / 2, canvas.clientHeight / 2]);
    };
    map.on('click', onClick);
    canvas.addEventListener('keydown', onKey);
    return () => {
      map.off('click', onClick);
      canvas.removeEventListener('keydown', onKey);
    };
  }, [map]);

  useEffect(() => {
    if (!point) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPoint(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [point]);

  const blocks = useMemo(
    () => (map && point && activeIds.length > 0 ? inspect(map, point, activeIds, titles) : null),
    [map, point, activeIds, titles],
  );
  if (!blocks) return null;
  return (
    <FeaturePopup
      label={t('app_feature_info')}
      noValue={t('noValue')}
      blocks={blocks}
      className="pointer-events-auto"
    />
  );
}
