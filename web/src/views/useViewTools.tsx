// SPDX-License-Identifier: GPL-3.0-or-later
// Actions of the action bar of a view card (ViewCard.tsx) and the dialog
// some open: the full-size legend of a raster, the issues of the metadata
// check. Closing a dialog returns focus to the control that opened it.
import { useRef, useState } from 'react';
import type * as React from 'react';

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useI18n } from '@/i18n/context';
import { isMessageKey } from '@/i18n/translate';
import { notify } from '@/notifications';
import { useMap } from '@/map/context';
import { useOptionalProjects } from '@/projects/store';

import { viewExtent, zoomToExtent } from './tools';
import type { MetadataIssue, ViewItem } from './types';

export interface ToolsState {
  zoom: (view: ViewItem) => Promise<void>;
  showLegend: (view: ViewItem) => void;
  showIssues: (view: ViewItem) => void;
}

type Shown = { kind: 'legend'; src: string } | { kind: 'issues'; issues: readonly MetadataIssue[] };

/** The tool actions and the dialog they open. */
export function useViewTools(): [ToolsState, React.ReactNode] {
  const { t } = useI18n();
  const map = useMap();
  const { current } = useOptionalProjects();
  const [shown, setShown] = useState<Shown | null>(null);
  // The control that opened the dialog: focus goes back to it.
  const opener = useRef<HTMLElement | null>(null);
  const show = (next: Shown) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setShown(next);
  };
  const tools: ToolsState = {
    async zoom(view) {
      const extent = await viewExtent(view, current?.id ?? null);
      if (!extent) {
        notify({ title: t('app_view_no_extent'), history: false });
        return;
      }
      if (map) zoomToExtent(map, extent);
    },
    showLegend(view) {
      if (view.raster?.legend) show({ kind: 'legend', src: view.raster.legend });
    },
    showIssues(view) {
      if (view.metadataCheck) show({ kind: 'issues', issues: view.metadataCheck.issues });
    },
  };
  const dialog = (
    <Dialog open={shown !== null} onOpenChange={(open) => !open && setShown(null)}>
      <DialogContent
        className="sm:max-w-3xl"
        aria-describedby={undefined}
        onCloseAutoFocus={(e) => {
          const el = opener.current;
          if (el?.isConnected) {
            e.preventDefault();
            el.focus();
          }
        }}>
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">
            {shown?.kind === 'issues' ? t('validate_meta_modal_title') : t('fold_view_legend')}
          </DialogTitle>
        </DialogHeader>
        {shown?.kind === 'legend' && (
          <DialogBody className="items-center">
            <img
              src={shown.src}
              alt={t('fold_view_legend')}
              referrerPolicy="no-referrer"
              className="max-w-full"
            />
          </DialogBody>
        )}
        {shown?.kind === 'issues' && (
          <DialogBody>
            {shown.issues.length === 0 ? (
              <p>{t('validate_meta_no_issue')}</p>
            ) : (
              shown.issues.map((issue, i) => (
                <section key={i} className="flex flex-col gap-1">
                  <h3 className="text-body">
                    {isMessageKey(issue.test) ? t(issue.test) : issue.test}
                  </h3>
                  <ul className="list-disc ps-5 text-small text-muted-foreground">
                    {issue.reasons.map((r) => (
                      <li key={r}>{isMessageKey(r) ? t(r) : r}</li>
                    ))}
                  </ul>
                </section>
              ))
            )}
          </DialogBody>
        )}
      </DialogContent>
    </Dialog>
  );
  return [tools, dialog];
}
