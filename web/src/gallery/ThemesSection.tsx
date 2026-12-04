// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Themes & Map section at the top of /gallery: shows all 8 built-in MapX
 * themes (UI + Map) side-by-side with scoped `data-mx-theme` cards, a live
 * MapLibre + MapxStyle basemap preview (replacing the legacy mapx-style demo
 * app), and the active theme's UI & map tokens.
 */
import { lazy, Suspense, useState } from 'react';

import { Panel } from '@/components/panel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';
import { listThemes } from '@/mapx-style/themes';
import { useTheme } from '@/theme/useTheme';

const MapStylePreview = lazy(() => import('./MapStylePreview'));

const ALL_THEMES = listThemes();

export function ThemesSection() {
  const { id, theme, setPreference } = useTheme();
  const [showMap, setShowMap] = useState(
    import.meta.env.MODE !== 'test' && import.meta.env.MODE !== 'e2e',
  );

  const uiKeys = Object.keys(theme.colors).filter((k) => k.startsWith('mx_ui_'));
  const mapKeys = Object.keys(theme.colors).filter((k) => k.startsWith('mx_map_'));

  return (
    <section
      id="themes-and-map"
      aria-labelledby="heading-themes-and-map"
      className="flex scroll-mt-20 flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-1">
        <h2 id="heading-themes-and-map" className="text-title">
          Themes &amp; Map
        </h2>
        <span className="text-small text-muted-foreground">
          8 MapX themes (UI + basemap) — click any theme to preview across the whole page
        </span>
      </div>

      {/* 8-theme matrix: each card carries its own scoped data-mx-theme */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {ALL_THEMES.map((t) => {
          const active = t.id === id;
          return (
            <button
              key={t.id}
              type="button"
              data-mx-theme={t.id}
              aria-pressed={active}
              onClick={() => setPreference(t.id)}
              className={cn(
                cardClass,
                'flex cursor-pointer flex-col gap-2.5 border p-3.5 text-start transition-colors',
                active
                  ? 'border-ring ring-2 ring-ring'
                  : 'border-border hover:border-muted-foreground',
              )}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-body text-foreground">{t.label.en ?? t.id}</span>
                <span className="font-mono text-meta text-muted-foreground">{t.id}</span>
              </div>
              <p className="line-clamp-2 text-meta text-muted-foreground">
                {t.description.en ?? ''}
              </p>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="flex items-center gap-1" aria-hidden="true">
                  <span className="size-4 rounded-sm border border-border bg-background" />
                  <span className="size-4 rounded-sm border border-border bg-muted" />
                  <span className="size-4 rounded-sm border border-border bg-accent" />
                  <span className="size-4 rounded-sm border border-border bg-foreground" />
                  <span className="size-4 rounded-sm border border-border bg-ring" />
                </span>
                <span className="flex flex-wrap gap-1">
                  <Badge variant="outline">{t.dark ? 'dark' : 'light'}</Badge>
                  {t.tree && <Badge variant="outline">tree</Badge>}
                  {t.water && <Badge variant="outline">water</Badge>}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Live MapxStyle basemap preview */}
      <div className={cn(cardClass, 'flex flex-col gap-3 p-4')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-body">Live MapX basemap ({theme.label.en ?? theme.id})</h3>
            <p className="text-small text-muted-foreground">
              Restyles in place with MapxStyle when switching any of the 8 themes or toggling dark /
              vegetation / water.
            </p>
          </div>
          <Button type="button" onClick={() => setShowMap((v) => !v)}>
            {showMap ? 'Hide map preview' : 'Show live map preview'}
          </Button>
        </div>
        {showMap && (
          <Suspense
            fallback={
              <div className="flex h-72 items-center justify-center rounded-md border border-border bg-muted text-small text-muted-foreground">
                Loading MapX style preview…
              </div>
            }>
            <MapStylePreview />
          </Suspense>
        )}
      </div>

      {/* Token inventory of the active theme */}
      <Panel
        collapsible
        defaultOpen={false}
        title={`Theme tokens (${uiKeys.length} UI, ${mapKeys.length} map)`}
        headingLevel={3}
        className="shadow-none">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <h4 className="text-small text-muted-foreground">UI tokens (mx_ui_*)</h4>
            <ul className="grid gap-1 font-mono text-meta">
              {uiKeys.map((k) => {
                const entry = theme.colors[k as keyof typeof theme.colors];
                return (
                  <li key={k} className="flex items-center justify-between gap-2">
                    <span className="truncate">{k}</span>
                    <span className="shrink-0 text-muted-foreground">{entry.color}</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="flex flex-col gap-1.5">
            <h4 className="text-small text-muted-foreground">Map tokens (mx_map_*)</h4>
            <ul className="grid gap-1 font-mono text-meta">
              {mapKeys.map((k) => {
                const entry = theme.colors[k as keyof typeof theme.colors];
                return (
                  <li key={k} className="flex items-center justify-between gap-2">
                    <span className="truncate">{k}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {entry.visibility === 'none' ? 'none' : entry.color}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </Panel>
    </section>
  );
}
