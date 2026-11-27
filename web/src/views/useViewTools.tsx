// SPDX-License-Identifier: GPL-3.0-or-later
// Actions of the view tools (ViewTools.tsx) and the dialog they open: the
// full-size legend of a raster, the issues of the metadata check.
import { useEffect, useRef, useState } from 'react';
import type * as React from 'react';

import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '@/i18n/context';
import { isMessageKey } from '@/i18n/translate';
import { toast } from '@/lib/toast';
import { useMap } from '@/map/context';
import { useOptionalProjects } from '@/projects/store';

import { resolveText } from './model';
import { useViews } from './store';
import { viewExtent, zoomToExtent } from './tools';
import { ViewSettings } from './ViewSettings';
import type { MetadataIssue, ViewItem } from './types';

export interface ToolsState {
  zoom: (view: ViewItem) => Promise<void>;
  showLegend: (view: ViewItem) => void;
  showIssues: (view: ViewItem) => void;
  /** Filters and transparency (ViewSettings.tsx). */
  showSettings: (view: ViewItem) => void;
}

type Shown = { kind: 'legend'; view: string; src: string } | { kind: 'issues'; view: string; issues: readonly MetadataIssue[] };

/** The tool actions and the dialog they open. */
export function useViewTools(): [ToolsState, React.ReactNode] {
  const { t, language } = useI18n();
  const map = useMap();
  const [settings, setSettings] = useState<ViewItem | null>(null);
  const { active } = useViews();
  // The settings of a view close when it is switched off (it forgets its filters).
  const settingsId = settings?.id ?? null;
  useEffect(() => {
    if (!settingsId) return;
    return active.subscribe(() => {
      if (!active.getSnapshot().includes(settingsId)) setSettings(null);
    });
  }, [active, settingsId]);
  const { current } = useOptionalProjects();
  const [shown, setShown] = useState<Shown | null>(null);
  // The view of the last dialog: `shown` is already null when focus returns.
  const lastView = useRef<string | null>(null);
  const show = (next: Shown) => {
    lastView.current = next.view;
    setShown(next);
  };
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
      if (view.raster?.legend) show({ kind: 'legend', view: view.id, src: view.raster.legend });
    },
    showSettings(view) {
      setSettings(view);
    },
    showIssues(view) {
      if (view.metadataCheck) show({ kind: 'issues', view: view.id, issues: view.metadataCheck.issues });
    },
  };
  const dialog = (
    <Dialog open={shown !== null} onOpenChange={(open) => !open && setShown(null)}>
      <DialogContent
        className="sm:max-w-3xl"
        aria-describedby={undefined}
        // Back to the row of the view: the dialog has no trigger of its own.
        onCloseAutoFocus={(e) => {
          const row = lastView.current && document.querySelector<HTMLElement>(`[role="treeitem"][data-view-id="${CSS.escape(lastView.current)}"]`);
          if (row) {
            e.preventDefault();
            row.focus();
          }
        }}
      >
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{shown?.kind === 'issues' ? t('validate_meta_modal_title') : t('fold_view_legend')}</DialogTitle>
        </DialogHeader>
        {shown?.kind === 'legend' && (
          <DialogBody className="items-center">
            <img src={shown.src} alt={t('fold_view_legend')} referrerPolicy="no-referrer" className="max-w-full" />
          </DialogBody>
        )}
        {shown?.kind === 'issues' && (
          <DialogBody>
            {shown.issues.length === 0 ? (
              <p>{t('validate_meta_no_issue')}</p>
            ) : (
              shown.issues.map((issue, i) => (
                <section key={i} className="flex flex-col gap-1">
                  <h3 className="text-body">{isMessageKey(issue.test) ? t(issue.test) : issue.test}</h3>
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
  const settingsPanel = (
    <ViewSettings
      view={settings}
      title={settings ? resolveText(settings.title, language).text || settings.id : ''}
      onClose={() => setSettings(null)}
    />
  );
  return [
    tools,
    <>
      {dialog}
      {settingsPanel}
    </>,
  ];
}
