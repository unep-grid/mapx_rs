// SPDX-License-Identifier: GPL-3.0-or-later
// The app shell (board 05): the map is the canvas, full-bleed; every piece of
// chrome is a floating panel pinned to a corner, 15 px from the edges, so the
// map never reflows:
//   1 side panel (top left, 470 px, resizable) and its handle;
//   2 map controls (top right) and their handle;
//   4 notifications (bottom left);
//   5 feature popup and 6 attribution (bottom right; attribution in MapView).
// Narrow screens: the side panel becomes a full sheet, and the map controls
// hide behind their handle; both closed at start, so the map comes first.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { panelIcons } from '@/components/icons';
import { PanelHandle } from '@/components/panel-handle';
import { useI18n } from '@/i18n/context';
import { MapContext, type MaplibreMap, MapStyleContext, type MapxStyle } from '@/map/context';
import { parseMapHash } from '@/map/hash';
import { cardClass } from '@/lib/surface';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { InvitationGate } from '@/projects/InvitationGate';
import { ProjectMapSync } from '@/projects/ProjectMapSync';
import { useProjects, useProjectStore } from '@/projects/store';
import { resolveText } from '@/views/model';
import { ViewsProvider } from '@/views/ViewsProvider';

import { FeatureInfo } from './FeatureInfo';

const AttributeTable = lazy(() => import('@/views/AttributeTable'));
import { browserStorage, clampWidth, DEFAULT_LAYOUT, type Layout, readLayout, writeLayout } from './layout';
import { MainPanel } from './MainPanel';
import { MapControls } from './MapControls';
import { NARROW_QUERY, useMediaQuery, useViewportWidth } from './viewport';

// MapLibre and PMTiles: their own chunk, loaded after the shell paints.
const MapView = lazy(() => import('@/map/MapView'));

const IDS = { panel: 'mx-main-panel', controls: 'mx-map-controls', notifications: 'mx-notifications' } as const;

/** Header title when no project is open (none visible, or still loading). */
const NO_PROJECT = 'MapX';

/** Widest side panel for a viewport: the controls and some map stay visible. */
const maxPanelWidth = (viewport: number): number => clampWidth(viewport - 220);

export function Shell() {
  const { t, language } = useI18n();
  const projects = useProjects();
  const store = useProjectStore();
  const projectTitle = projects.current ? resolveText(projects.current.title, language).text || projects.current.id : NO_PROJECT;
  // A URL naming a project the visitor may not see: say so once (the default
  // project is open instead).
  useEffect(() => {
    if (!projects.missing) return;
    toast({ title: t('project_access_denied') });
    store.clearMissing();
  }, [projects.missing, store, t]);
  // The API failed (not a 404): the URL is kept; say so.
  useEffect(() => {
    if (projects.status === 'error') toast({ title: t('project_list_error') });
  }, [projects.status, t]);
  const narrow = useMediaQuery(NARROW_QUERY);
  const viewport = useViewportWidth();
  // A position in the URL (#map=) wins over the first project's own.
  const [positionInUrl] = useState(() => parseMapHash(window.location.hash) !== null);
  const [map, setMap] = useState<MaplibreMap | null>(null);
  const [style, setStyle] = useState<MapxStyle | null>(null);
  const [layout, setLayout] = useState<Layout>(() => readLayout(browserStorage()));
  // On narrow screens the panel covers the map: closed at start, not persisted.
  const [sheetOpen, setSheetOpen] = useState(false);
  // Same for the map controls: hidden at start, behind their handle.
  const [narrowControls, setNarrowControls] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const panelHandle = useRef<HTMLButtonElement>(null);

  useEffect(() => writeLayout(browserStorage(), layout), [layout]);

  // Stable: MapView creates its map once per callback identity.
  const onMap = useCallback((m: MaplibreMap | null, s: MapxStyle | null) => {
    setMap(m);
    setStyle(s);
  }, []);

  const panelOpen = narrow ? sheetOpen : layout.panel.open;
  const togglePanel = () =>
    narrow ? setSheetOpen((o) => !o) : setLayout((l) => ({ ...l, panel: { ...l.panel, open: !l.panel.open } }));
  const controlsOpen = narrow ? narrowControls : layout.controls.open;
  const toggleControls = () =>
    narrow ? setNarrowControls((o) => !o) : setLayout((l) => ({ ...l, controls: { open: !l.controls.open } }));
  const width = Math.min(layout.panel.width, maxPanelWidth(viewport));
  // An open sheet covers the map: everything under it is inert, so focus stays in the sheet.
  const covered = narrow && sheetOpen ? true : undefined;

  return (
    <MapContext value={map}>
      <MapStyleContext value={style}>
        <ProjectMapSync positionInUrl={positionInUrl} />
        <InvitationGate />
        <ViewsProvider>
          <div data-slot="shell" className="relative h-svh w-full overflow-hidden bg-background">
            <main className="absolute inset-0" inert={covered}>
              <Suspense fallback={null}>
                <MapView onMap={onMap} />
              </Suspense>
            </main>

            {/* 1 · side panel and its handle */}
            {/* On a sheet, Escape closes it and returns to its handle. */}
            <div
              data-slot="panel-region"
              onKeyDown={(e) => {
                // A floating surface in the sheet (popover, menu, dialog) closes first.
                const floating = e.target instanceof Element && e.target.closest('[data-radix-popper-content-wrapper], [role="dialog"]');
                if (narrow && sheetOpen && e.key === 'Escape' && !floating) {
                  setSheetOpen(false);
                  panelHandle.current?.focus();
                }
              }}
              className={cn('pointer-events-none absolute z-10', narrow ? 'inset-0' : 'start-[15px] top-[15px] bottom-[60px]')}
            >
              <PanelHandle
                ref={panelHandle}
                label={t('btn_panel_main')}
                icon={panelIcons.mainHandle}
                expanded={panelOpen}
                controls={IDS.panel}
                onClick={togglePanel}
                className={cn('pointer-events-auto absolute z-10', narrow ? 'start-[15px] top-[15px]' : 'start-0 top-0')}
              />
              {panelOpen && (
                <MainPanel
                  id={IDS.panel}
                  project={projectTitle}
                  width={width}
                  maxWidth={maxPanelWidth(viewport)}
                  onWidthChange={(w) => setLayout((l) => ({ ...l, panel: { ...l.panel, width: w } }))}
                  sheet={narrow}
                  onResetLayout={() => setLayout(DEFAULT_LAYOUT)}
                />
              )}
            </div>

            {/* 2 · map controls and their handle */}
            {/* Open, the handle and the controls are one surface (attached handle). */}
            <div className="pointer-events-none absolute end-[15px] top-[15px] flex flex-col items-end" inert={covered}>
              <PanelHandle
                label={t('btn_panel_controls')}
                icon={panelIcons.controlsHandle}
                attached
                expanded={controlsOpen}
                controls={IDS.controls}
                onClick={toggleControls}
                className="pointer-events-auto"
              />
              {controlsOpen && <MapControls id={IDS.controls} className="rounded-se-none" />}
            </div>

            {/* 4 · notifications */}
            <div className="pointer-events-none absolute start-[15px] bottom-[15px] z-20 flex flex-col-reverse items-start gap-2" inert={covered}>
              <PanelHandle
                label={t('nc_button')}
                icon={panelIcons.notifications}
                expanded={notificationsOpen}
                controls={IDS.notifications}
                onClick={() => setNotificationsOpen((o) => !o)}
                className="pointer-events-auto"
              />
              {notificationsOpen && (
                <section
                  id={IDS.notifications}
                  aria-label={t('nc_button')}
                  className={cn(cardClass, 'pointer-events-auto w-72 p-4 text-small text-muted-foreground')}
                >
                  {t('app_notifications_empty')}
                </section>
              )}
            </div>

            {/* The attribute table of a view, docked at the foot of the map (docs/views.md). */}
            <div
              data-slot="table-region"
              className="pointer-events-none absolute bottom-[30px] end-[15px] h-[40%] min-h-48"
              style={{ insetInlineStart: !narrow && panelOpen ? width + 30 : 15 }}
              inert={covered}
            >
              <Suspense fallback={null}>
                <AttributeTable />
              </Suspense>
            </div>

            {/* 5 · feature popup, above the attribution line */}
            <div className="pointer-events-none absolute end-[15px] bottom-[30px] flex max-w-[calc(100%-30px)] flex-col items-end" inert={covered}>
              <FeatureInfo />
            </div>
          </div>
        </ViewsProvider>
      </MapStyleContext>
    </MapContext>
  );
}
