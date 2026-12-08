// SPDX-License-Identifier: GPL-3.0-or-later
// Right-click context menu on map features: if the user holds edit permission
// on a hit vector view's source, offers opening SourceTableEditor focused on
// the clicked feature gid (and reserves "Edit geometry" as Soon until the
// Map Draw tool lands). Also offers inspecting attributes and copying coordinates.
import { Copy, Pencil, PenTool, TableProperties } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/i18n/context';
import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';
import { useMap } from '@/map/context';
import { isPicking } from '@/map/pick';
import { useOptionalProjects } from '@/projects/store';
import { sourceEditorStore } from '@/sources/store';
import { indexViews } from '@/views/model';
import { useViews } from '@/views/store';
import type { ViewItem } from '@/views/types';

import {
  CLICK_PIXEL_MARGIN,
  inspectViewVectorAtPoint,
  type InspectedFeature,
  type InspectedViewBlock,
  type Point,
} from './inspect';
import { inspectStore } from './inspect-store';

interface ContextHit {
  viewId: string;
  title: string;
  viewType: string;
  sourceId: string | null;
  features: readonly InspectedFeature[];
  firstGid: number | null;
}

interface MenuState {
  x: number;
  y: number;
  point: Point;
  lngLat: readonly [number, number];
  hits: readonly ContextHit[];
}

interface EditPerm {
  canEdit: boolean;
  canEditGeometry: boolean;
}

async function fetchCanEdit(
  projectId: string,
  sourceId: string,
  signal: AbortSignal,
): Promise<EditPerm> {
  try {
    const res = await fetch(
      `/api/projects/${encodeURIComponent(projectId)}/sources/${encodeURIComponent(sourceId)}/can-edit`,
      { signal },
    );
    if (!res.ok) return { canEdit: false, canEditGeometry: false };
    const data = (await res.json()) as Partial<EditPerm>;
    return {
      canEdit: Boolean(data.canEdit),
      canEditGeometry: Boolean(data.canEditGeometry),
    };
  } catch {
    return { canEdit: false, canEditGeometry: false };
  }
}

export function MapContextMenu() {
  const { t, language } = useI18n();
  const map = useMap();
  const projects = useOptionalProjects();
  const projectId = projects?.current?.id ?? null;
  const { views, active } = useViews();
  const activeIds = useSyncExternalStore(active.subscribe, active.getSnapshot);

  const [menu, setMenu] = useState<MenuState | null>(null);
  const [perms, setPerms] = useState<Readonly<Record<string, EditPerm>>>({});
  const menuRef = useRef<HTMLDivElement>(null);

  const viewMap = useMemo(() => {
    const out = new Map<string, { view: ViewItem; title: string }>();
    if (!views) return out;
    for (const entry of indexViews(views, language)) {
      out.set(entry.view.id, { view: entry.view, title: entry.title });
    }
    return out;
  }, [views, language]);

  const activeRef = useRef(activeIds);
  const viewMapRef = useRef(viewMap);
  useEffect(() => {
    activeRef.current = activeIds;
    viewMapRef.current = viewMap;
  }, [activeIds, viewMap]);

  useEffect(() => {
    if (!map) return;
    const onContextMenu = (e: {
      point: { x: number; y: number };
      lngLat: { lng: number; lat: number };
      preventDefault?: () => void;
      originalEvent?: MouseEvent;
    }) => {
      if (isPicking()) return;
      e.preventDefault?.();
      e.originalEvent?.preventDefault?.();

      const point: Point = [e.point.x, e.point.y];
      const hits: ContextHit[] = [];

      for (const viewId of [...activeRef.current].reverse()) {
        const entry = viewMapRef.current.get(viewId);
        const view = entry?.view;
        const type = view?.type ?? 'vt';
        if (type === 'rt') continue;

        const features = inspectViewVectorAtPoint(map, point, viewId, CLICK_PIXEL_MARGIN);
        if (features.length === 0) continue;

        const numericGid = features.find((f) => typeof f.featureId === 'number')?.featureId;
        hits.push({
          viewId,
          title: entry?.title ?? viewId,
          viewType: type,
          sourceId: type === 'vt' ? (view?.vector?.source ?? null) : null,
          features,
          firstGid: typeof numericGid === 'number' ? numericGid : null,
        });
      }

      const clientX = e.originalEvent?.clientX ?? e.point.x;
      const clientY = e.originalEvent?.clientY ?? e.point.y;
      setPerms({});
      setMenu({
        x: clientX,
        y: clientY,
        point,
        lngLat: [e.lngLat.lng, e.lngLat.lat],
        hits,
      });
    };

    map.on('contextmenu', onContextMenu);
    return () => {
      map.off('contextmenu', onContextMenu);
    };
  }, [map]);

  // Resolve edit permissions for hit vt sources whenever the menu opens.
  useEffect(() => {
    if (!menu || !projectId) return;
    const sourceIds = [
      ...new Set(menu.hits.map((h) => h.sourceId).filter((s): s is string => Boolean(s))),
    ];
    if (sourceIds.length === 0) return;

    const controller = new AbortController();
    void Promise.all(
      sourceIds.map(
        async (sid) => [sid, await fetchCanEdit(projectId, sid, controller.signal)] as const,
      ),
    ).then((results) => {
      if (controller.signal.aborted) return;
      const next: Record<string, EditPerm> = {};
      for (const [sid, p] of results) next[sid] = p;
      setPerms(next);
    });
    return () => controller.abort();
  }, [menu, projectId]);

  // Close on Escape or pointer down outside the menu.
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && e.target instanceof Node && !menuRef.current.contains(e.target)) {
        setMenu(null);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [menu]);

  if (!menu) return null;

  const menuWidth = 260;
  const maxLeft =
    typeof window !== 'undefined' ? Math.max(8, window.innerWidth - menuWidth - 8) : menu.x;
  const maxTop = typeof window !== 'undefined' ? Math.max(8, window.innerHeight - 220) : menu.y;
  const left = Math.min(Math.max(8, menu.x), maxLeft);
  const top = Math.min(Math.max(8, menu.y), maxTop);

  const handleInspect = () => {
    const blocks: InspectedViewBlock[] = menu.hits.map((h) => ({
      viewId: h.viewId,
      title: h.title,
      viewType: h.viewType,
      features: h.features,
      filterable:
        (h.viewType === 'vt' || h.viewType === 'vp' || h.viewType === 'gj') &&
        h.features.some((f) => f.featureId !== null),
    }));
    if (blocks.length > 0) inspectStore.set(menu.point, blocks);
    setMenu(null);
  };

  const handleCopyCoords = () => {
    const text = `${menu.lngLat[0].toFixed(5)}, ${menu.lngLat[1].toFixed(5)}`;
    void navigator.clipboard?.writeText(text);
    setMenu(null);
  };

  const itemClass = cn(
    'flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-start text-small text-foreground transition-colors hover:bg-accent',
    focusRing,
  );

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={t('app_feature_info')}
      data-slot="map-context-menu"
      style={{ left, top }}
      className="pointer-events-auto fixed z-50 w-64 rounded-lg border border-border bg-background p-1.5 shadow-md">
      {menu.hits.map((hit) => {
        const sourceId = hit.sourceId;
        const perm = sourceId ? perms[sourceId] : undefined;
        const canEditAttr = Boolean(projectId && sourceId && perm?.canEdit);
        return (
          <div key={hit.viewId} className="mb-1 border-b border-border pb-1 last:mb-0">
            <p className="truncate px-2.5 py-1 text-meta text-muted-foreground">{hit.title}</p>
            {canEditAttr && sourceId && projectId && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className={itemClass}
                  onClick={() => {
                    sourceEditorStore.open(
                      projectId,
                      sourceId,
                      hit.title,
                      hit.firstGid ?? undefined,
                    );
                    setMenu(null);
                  }}>
                  <Pencil aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">
                    {t('btn_edit_source_attributes_table')}
                    {hit.firstGid !== null ? ` (#${hit.firstGid})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  aria-disabled="true"
                  className={cn(
                    itemClass,
                    'cursor-not-allowed text-muted-foreground opacity-70 hover:bg-transparent',
                  )}
                  onClick={(e) => e.preventDefault()}>
                  <PenTool aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">Edit geometry</span>
                  <Badge variant="secondary" className="shrink-0">
                    Soon
                  </Badge>
                </button>
              </>
            )}
          </div>
        );
      })}

      {menu.hits.length > 0 && (
        <button type="button" role="menuitem" className={itemClass} onClick={handleInspect}>
          <TableProperties aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <span>{t('app_feature_info')}</span>
        </button>
      )}

      <button type="button" role="menuitem" className={itemClass} onClick={handleCopyCoords}>
        <Copy aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="tabular-nums">
          {menu.lngLat[0].toFixed(4)}, {menu.lngLat[1].toFixed(4)}
        </span>
      </button>
    </div>
  );
}
