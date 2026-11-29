// SPDX-License-Identifier: GPL-3.0-or-later
// Map controls (board 05, region 2): the two-column circle grid at the top
// right, in the MapX order: navigation, theme toggles, relief and imagery,
// tools, then links. Tools that arrive later are shown disabled.
import { useSyncExternalStore } from 'react';

import { controlIcons } from '@/components/icons';
import { cn } from '@/lib/utils';
import { ControlGroup, MapControlButton } from '@/components/map-control';
import { useI18n } from '@/i18n/context';
import { useMap, useMapStyle } from '@/map/context';
import type { MapxStyle } from '@/mapx-style/MapxStyle';
import { notify } from '@/notifications';
import { ThemeToggleButtons } from '@/theme/ThemeToggle';
import { DEFAULT_PROJECT_MAP, globeAllowed } from '@/projects/map-settings';
import { useOptionalProjects } from '@/projects/store';

const DOCS_URL = 'https://docs.mapx.org';
const SOURCE_URL = 'https://github.com/unep-grid/mapx';
/** Rotation step of the rotate buttons, as in MapX. */
const ROTATE_STEP = 30;

const noop = () => () => {};
const off = { satellite: false, globe: false, terrain: false };

function useStyleState(style: MapxStyle | null) {
  return useSyncExternalStore(
    style ? (fn) => style.subscribe(fn) : noop,
    () => (style ? style.getState() : null),
    () => null,
  );
}

export function MapControls({ id, className }: { id: string; className?: string }) {
  const { t } = useI18n();
  const map = useMap();
  const style = useMapStyle();
  const state = useStyleState(style) ?? off;
  const { current } = useOptionalProjects();
  const ready = map !== null;
  const later = () => notify({ title: t('app_coming_soon'), history: false });
  const open = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };

  return (
    // Bounded by the viewport (short landscape screens): the grid scrolls.
    <ControlGroup
      id={id}
      label={t('app_map_controls')}
      className={cn('pointer-events-auto max-h-[calc(100svh-80px)] overflow-y-auto', className)}>
      <MapControlButton
        label={t('btn_zoom_in')}
        icon={controlIcons.zoomIn}
        disabled={!ready}
        onClick={() => map?.zoomIn()}
      />
      <MapControlButton
        label={t('btn_zoom_out')}
        icon={controlIcons.zoomOut}
        disabled={!ready}
        onClick={() => map?.zoomOut()}
      />
      <MapControlButton
        label={t('btn_map_rotate_left')}
        icon={controlIcons.rotateLeft}
        disabled={!ready}
        onClick={() => map?.easeTo({ bearing: map.getBearing() - ROTATE_STEP })}
      />
      <MapControlButton
        label={t('btn_map_rotate_right')}
        icon={controlIcons.rotateRight}
        disabled={!ready}
        onClick={() => map?.easeTo({ bearing: map.getBearing() + ROTATE_STEP })}
      />
      <MapControlButton
        label={t('btn_north_arrow')}
        icon={controlIcons.north}
        disabled={!ready}
        onClick={() => map?.resetNorthPitch()}
      />
      <MapControlButton
        label={t('btn_fullscreen')}
        icon={controlIcons.fullscreen}
        onClick={fullscreen}
      />
      <MapControlButton
        label={t('gc_geocoder')}
        icon={controlIcons.geocoder}
        disabled
        title={t('app_coming_soon')}
      />
      <ThemeToggleButtons />
      <MapControlButton
        label={t('btn_3d_terrain')}
        icon={controlIcons.terrain}
        pressed={state.terrain}
        disabled={!style}
        onClick={() => style?.setTerrain(!state.terrain)}
      />
      <MapControlButton
        label={t('btn_theme_sat')}
        icon={controlIcons.aerial}
        pressed={state.satellite}
        disabled={!style}
        onClick={() => style?.setSatellite(!state.satellite)}
      />
      <MapControlButton
        label={t('btn_globe')}
        icon={controlIcons.globe}
        pressed={state.globe}
        // Off when the project turns it off or limits panning (legacy).
        disabled={!style || !globeAllowed(current?.map ?? DEFAULT_PROJECT_MAP)}
        onClick={() => style?.setGlobe(!state.globe)}
      />
      <MapControlButton
        label={t('btn_map_composer')}
        icon={controlIcons.composer}
        onClick={later}
      />
      <MapControlButton
        label={t('draw_btn_toggle')}
        icon={controlIcons.draw}
        disabled
        title={t('app_coming_soon')}
      />
      <MapControlButton label={t('btn_share')} icon={controlIcons.share} onClick={later} />
      <MapControlButton label={t('btn_report')} icon={controlIcons.report} onClick={later} />
      <MapControlButton
        label={t('btn_doc_wiki')}
        icon={controlIcons.docs}
        onClick={() => open(DOCS_URL)}
      />
      <MapControlButton
        label={t('btn_source_code')}
        icon={controlIcons.source}
        onClick={() => open(SOURCE_URL)}
      />
      <MapControlButton label={t('btn_about')} icon={controlIcons.about} onClick={later} />
    </ControlGroup>
  );
}
