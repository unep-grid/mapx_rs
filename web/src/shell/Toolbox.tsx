// SPDX-License-Identifier: GPL-3.0-or-later
import { Compass, Maximize, Minimize, Minus, Plus } from 'lucide-react';
import { Direction } from 'radix-ui';
import { useSyncExternalStore } from 'react';
import type * as React from 'react';

import { IconButton } from '@/components/icon-button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/i18n/context';
import { useMap } from '@/map/context';

const subscribeFullscreen = (onChange: () => void) => {
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
};

function useFullscreen(): boolean {
  return useSyncExternalStore(
    subscribeFullscreen,
    () => document.fullscreenElement !== null && document.fullscreenElement !== undefined,
    () => false,
  );
}

function Control({ label, children, ...props }: { label: string; children: React.ReactElement } & Omit<React.ComponentProps<typeof IconButton>, 'aria-label' | 'children'>) {
  // The column sits at the end edge: tooltips open towards the map.
  const side = Direction.useDirection() === 'rtl' ? 'right' : 'left';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <IconButton aria-label={label} {...props}>
          {children}
        </IconButton>
      </TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Map controls column (the toolbox frame): zoom, north, fullscreen. */
export function Toolbox() {
  const { t } = useI18n();
  const map = useMap();
  const fullscreen = useFullscreen();
  const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled === true;

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  };

  return (
    <section
      aria-label={t('btn_panel_controls')}
      data-slot="toolbox"
      className="pointer-events-auto flex shrink-0 flex-col gap-1 rounded-lg border bg-card p-1 shadow-md"
    >
      <Control label={t('btn_zoom_in')} disabled={!map} onClick={() => map?.zoomIn()}>
        <Plus />
      </Control>
      <Control label={t('btn_zoom_out')} disabled={!map} onClick={() => map?.zoomOut()}>
        <Minus />
      </Control>
      <Control label={t('btn_north_arrow')} disabled={!map} onClick={() => map?.resetNorthPitch()}>
        <Compass />
      </Control>
      {canFullscreen && (
        <Control label={t('btn_fullscreen')} aria-pressed={fullscreen} onClick={toggleFullscreen}>
          {fullscreen ? <Minimize /> : <Maximize />}
        </Control>
      )}
    </section>
  );
}
