// SPDX-License-Identifier: GPL-3.0-or-later
// Actions of the view tools (ViewTools.tsx) and the full-size legend dialog.
import { useState } from 'react';
import type * as React from 'react';

import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '@/i18n/context';
import { toast } from '@/lib/toast';
import { useMap } from '@/map/context';
import { useOptionalProjects } from '@/projects/store';

import { viewExtent, zoomToExtent } from './tools';
import type { ViewItem } from './types';

export interface ToolsState {
  zoom: (view: ViewItem) => Promise<void>;
  showLegend: (view: ViewItem) => void;
}

/** The tool actions and the full-size legend dialog they open. */
export function useViewTools(): [ToolsState, React.ReactNode] {
  const { t } = useI18n();
  const map = useMap();
  const { current } = useOptionalProjects();
  const [legend, setLegend] = useState<{ src: string; title: string; view: string } | null>(null);
  const tools: ToolsState = {
    async zoom(view) {
      const extent = await viewExtent(view, current?.id ?? null);
      if (!extent) {
        toast({ title: t('app_view_no_extent') });
        return;
      }
      if (map) zoomToExtent(map, extent);
    },
    showLegend(view) {
      if (view.raster?.legend) setLegend({ src: view.raster.legend, title: t('fold_view_legend'), view: view.id });
    },
  };
  const dialog = (
    <Dialog open={legend !== null} onOpenChange={(open) => !open && setLegend(null)}>
      <DialogContent
        className="sm:max-w-3xl"
        aria-describedby={undefined}
        // Back to the row of the view: the dialog has no trigger of its own.
        onCloseAutoFocus={(e) => {
          const row = legend && document.querySelector<HTMLElement>(`[role="treeitem"][data-view-id="${CSS.escape(legend.view)}"]`);
          if (row) {
            e.preventDefault();
            row.focus();
          }
        }}
      >
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{legend?.title}</DialogTitle>
        </DialogHeader>
        <DialogBody className="items-center">{legend && <img src={legend.src} alt={legend.title} referrerPolicy="no-referrer" className="max-w-full" />}</DialogBody>
      </DialogContent>
    </Dialog>
  );
  return [tools, dialog];
}
