// SPDX-License-Identifier: GPL-3.0-or-later
// Headless map-click inspector: listens to map clicks (and Enter on the
// focused map canvas), queries active vector/local layers within ±5 px and
// active WMS raster layers via GetFeatureInfo, and publishes results to
// inspectStore (rendered inside the Dashboard as FeatureInspectWidgetCard).
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import { useI18n } from '@/i18n/context';
import { useMap } from '@/map/context';
import { isPicking } from '@/map/pick';
import { queryWmsFeatureInfo } from '@/map/wms-query';
import { indexViews } from '@/views/model';
import { useViews } from '@/views/store';
import type { ViewItem } from '@/views/types';
import { isWmsUrl } from '@/views/view-types/rt';

import {
  CLICK_PIXEL_MARGIN,
  inspectViewVectorAtPoint,
  type InspectedViewBlock,
  type Point,
} from './inspect';
import { inspectStore } from './inspect-store';

export function FeatureInfo() {
  const { language } = useI18n();
  const map = useMap();
  const { views, active } = useViews();
  const activeIds = useSyncExternalStore(active.subscribe, active.getSnapshot);
  const abortRef = useRef<AbortController | null>(null);

  const viewMap = useMemo(() => {
    const out = new Map<string, { view: ViewItem; title: string }>();
    if (!views) return out;
    for (const entry of indexViews(views, language)) {
      out.set(entry.view.id, { view: entry.view, title: entry.title });
    }
    return out;
  }, [views, language]);

  // Keep refs fresh so map listeners never re-subscribe on view/title updates.
  const activeRef = useRef(activeIds);
  const viewMapRef = useRef(viewMap);
  useEffect(() => {
    activeRef.current = activeIds;
    viewMapRef.current = viewMap;
  }, [activeIds, viewMap]);

  // Drop inspected blocks for views that were turned off.
  useEffect(() => {
    inspectStore.retainViews(new Set(activeIds));
  }, [activeIds]);

  useEffect(() => {
    if (!map) return;

    const runInspect = (point: Point) => {
      abortRef.current?.abort();
      const ids = activeRef.current;
      if (ids.length === 0) {
        inspectStore.clear();
        return;
      }

      const blocks: InspectedViewBlock[] = [];
      const wmsJobs: Array<{ viewId: string; tileUrl: string }> = [];

      // Query top-most views first (reverse of activation / draw order).
      for (const viewId of [...ids].reverse()) {
        const entry = viewMapRef.current.get(viewId);
        const view = entry?.view;
        const title = entry?.title ?? viewId;
        const type = view?.type ?? 'vt';

        if (type === 'rt') {
          const tileUrl = view?.raster?.tiles[0];
          if (tileUrl && !view?.raster?.mirror && isWmsUrl(tileUrl)) {
            blocks.push({
              viewId,
              title,
              viewType: 'rt',
              features: [],
              filterable: false,
              loading: true,
            });
            wmsJobs.push({ viewId, tileUrl });
          }
          continue;
        }

        const features = inspectViewVectorAtPoint(map, point, viewId, CLICK_PIXEL_MARGIN);
        if (features.length > 0) {
          blocks.push({
            viewId,
            title,
            viewType: type,
            features,
            filterable:
              (type === 'vt' || type === 'vp' || type === 'gj') &&
              features.some((f) => f.featureId !== null),
          });
        }
      }

      if (blocks.length === 0) {
        inspectStore.clear();
        return;
      }

      const seq = inspectStore.set(point, blocks);
      if (wmsJobs.length === 0) return;

      const controller = new AbortController();
      abortRef.current = controller;

      for (const job of wmsJobs) {
        void queryWmsFeatureInfo(job.tileUrl, map, point, CLICK_PIXEL_MARGIN, controller.signal)
          .then((rows) => {
            if (controller.signal.aborted) return;
            inspectStore.updateBlock(seq, job.viewId, (prev) => {
              if (rows.length === 0) return null;
              return {
                ...prev,
                loading: false,
                features: rows.map((properties, i) => ({
                  key: `wms-${i}`,
                  featureId: null,
                  properties,
                })),
              };
            });
          })
          .catch(() => {
            if (controller.signal.aborted) return;
            // Remove empty/unreachable WMS blocks silently so they never show "[ No value ]".
            inspectStore.updateBlock(seq, job.viewId, () => null);
          });
      }
    };

    const onClick = (e: { point: { x: number; y: number } }) => {
      if (!isPicking()) runInspect([e.point.x, e.point.y]);
    };
    const canvas = map.getCanvas();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || isPicking()) return;
      runInspect([canvas.clientWidth / 2, canvas.clientHeight / 2]);
    };
    map.on('click', onClick);
    canvas.addEventListener('keydown', onKey);
    return () => {
      abortRef.current?.abort();
      map.off('click', onClick);
      canvas.removeEventListener('keydown', onKey);
    };
  }, [map]);

  return null;
}
