// SPDX-License-Identifier: GPL-3.0-or-later
// The map shell (docs/design.md, "Layout"): the map fills the page; the menu
// bar, the side panels and the toolbox float over it, so the map stays first.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type * as React from 'react';

import { useI18n } from '@/i18n/context';
import { MapContext, type MaplibreMap } from '@/map/context';
import { ViewsPanel } from '@/views/ViewsPanel';
import { ViewsProvider } from '@/views/ViewsProvider';

import { browserStorage, type Layout, PANEL_MAX, PANEL_MIN, type PanelLayout, type PanelSide, readLayout, writeLayout } from './layout';
import { MenuBar, type SheetToggle } from './MenuBar';
import { SidePanel } from './SidePanel';
import { Toolbox } from './Toolbox';
import { NARROW_QUERY, useMediaQuery, useViewportWidth } from './viewport';

// MapLibre and PMTiles: their own chunk, loaded after the shell paints.
const MapView = lazy(() => import('@/map/MapView'));

const PANEL_IDS = { left: 'mx-panel-views', right: 'mx-panel-tools' } as const;

/** Largest panel width for a viewport: two panels, the toolbox and some map stay visible. */
const maxPanelSize = (viewport: number): number => Math.max(PANEL_MIN, Math.min(PANEL_MAX, Math.floor(viewport * 0.36)));

export function Shell() {
  const { t } = useI18n();
  const narrow = useMediaQuery(NARROW_QUERY);
  const viewport = useViewportWidth();
  const [map, setMap] = useState<MaplibreMap | null>(null);
  const [layout, setLayout] = useState<Layout>(() => readLayout(browserStorage()));
  const [sheet, setSheet] = useState<PanelSide | null>(null);
  const leftToggle = useRef<HTMLButtonElement>(null);
  const rightToggle = useRef<HTMLButtonElement>(null);

  useEffect(() => writeLayout(browserStorage(), layout), [layout]);

  const titles = { left: t('btn_tab_views'), right: t('btn_tab_tools') };
  const toggles: SheetToggle[] = [
    { side: 'left', controls: PANEL_IDS.left, label: titles.left, ref: leftToggle },
    { side: 'right', controls: PANEL_IDS.right, label: titles.right, ref: rightToggle },
  ];
  const closeSheet = (side: PanelSide) => {
    setSheet(null);
    (side === 'left' ? leftToggle : rightToggle).current?.focus();
  };
  const panel = (side: PanelSide, children: React.ReactNode, bodyClassName?: string) => (
    <SidePanel
      id={PANEL_IDS[side]}
      side={side}
      title={titles[side]}
      sheet={narrow}
      open={sheet === side}
      onClose={() => closeSheet(side)}
      layout={layout[side]}
      maxSize={maxPanelSize(viewport)}
      onLayoutChange={(next: PanelLayout) => setLayout((l) => ({ ...l, [side]: next }))}
      bodyClassName={bodyClassName}
    >
      {children}
    </SidePanel>
  );

  return (
    <MapContext value={map}>
      <ViewsProvider>
        <div data-slot="shell" className="relative h-svh w-full overflow-hidden bg-background">
          <main className="absolute inset-0">
            <Suspense fallback={null}>
              <MapView onMap={setMap} />
            </Suspense>
          </main>
          <div className="pointer-events-none absolute inset-0 flex flex-col gap-2 p-(--mx-space-inset) pb-8">
            <MenuBar narrow={narrow} sheet={sheet} onSheet={setSheet} toggles={toggles} />
            <div className="relative flex min-h-0 flex-1 items-start gap-2">
              {/* The views list scrolls by itself, under its search box. */}
              {panel('left', <ViewsPanel />, 'flex flex-col overflow-hidden')}
              <div className="min-w-0 flex-1" />
              {panel('right', <p className="text-small text-muted-foreground">{t('app_tools_empty')}</p>)}
              <Toolbox />
            </div>
          </div>
        </div>
      </ViewsProvider>
    </MapContext>
  );
}
