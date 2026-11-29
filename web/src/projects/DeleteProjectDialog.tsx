// SPDX-License-Identifier: GPL-3.0-or-later
// "Delete project" (docs/projects.md, "Deletion"), from the legacy staged
// deletion: the analysis first (views, sources, themes; what other projects
// still use blocks it), then the project name typed again.
import { useEffect, useId, useState } from 'react';
import type * as React from 'react';

import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { roundButtonClass } from '@/lib/form';
import { cn } from '@/lib/utils';
import { resolveText } from '@/views/model';

import {
  type BlockerKind,
  createDeletionApi,
  type DeletionAnalysis,
  type DeletionApi,
  deletionErrorKey,
} from './delete';

const BLOCKER_TEXT: Record<BlockerKind, MessageKey> = {
  view: 'app_delete_used_by',
  join: 'app_delete_joined_by',
  version: 'app_delete_version_of',
  theme: 'app_delete_theme_of',
};

export interface DeleteProjectDialogProps {
  projectId: string;
  onClose: () => void;
  onDeleted: (title: string) => void;
  api?: DeletionApi;
}

export function DeleteProjectDialog({
  projectId,
  onClose,
  onDeleted,
  api: given,
}: DeleteProjectDialogProps) {
  const { t, language } = useI18n();
  const [api] = useState(() => given ?? createDeletionApi());
  const [analysis, setAnalysis] = useState<DeletionAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const ids = { confirm: useId(), form: useId(), error: useId() };

  useEffect(() => {
    let current = true;
    void api.analyse(projectId).then((r) => {
      if (!current) return;
      if (r.ok) setAnalysis(r.value);
      else setError(t(deletionErrorKey(r.error) as MessageKey));
    });
    return () => {
      current = false;
    };
  }, [api, projectId, t]);

  // The name to type, as the API checks it.
  const name = analysis?.confirm ?? '';
  const shown = analysis ? resolveText(analysis.title, language).text || analysis.projectId : '';
  const blocked = (analysis?.usedElsewhere.length ?? 0) > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!analysis || busy || blocked) return;
    setBusy(true);
    setError(null);
    const r = await api.remove(projectId, typed);
    setBusy(false);
    if (r.ok) onDeleted(shown);
    else setError(t(deletionErrorKey(r.error) as MessageKey));
  };

  const section = (label: string, items: string[]) =>
    items.length > 0 && (
      <details className="text-small">
        <summary className="cursor-pointer">
          {label} ({items.length})
        </summary>
        <ul className="mt-1 max-h-32 overflow-y-auto ps-4">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </details>
    );

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}>
      <DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{t('project_delete_title')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="gap-3">
          {!analysis && !error && (
            <p className="text-muted-foreground">{t('project_delete_analyze')}</p>
          )}
          {analysis && (
            <>
              <p className="text-body" dir="auto">
                {shown}
              </p>
              {section(t('project_delete_table_views'), analysis.views)}
              {section(
                t('project_delete_table_sources'),
                analysis.sources.map(
                  (s) => `${resolveText(s.title, language).text || s.id} (${s.id})`,
                ),
              )}
              {section(t('project_delete_table_themes'), analysis.themes)}
              {section(
                t('app_delete_shared_with'),
                analysis.sharedWith.map((s) => `${s.viewId} → ${s.projectId}`),
              )}
              {blocked ? (
                <div role="alert" className="text-small text-destructive">
                  <p>{t('app_delete_in_use')}</p>
                  <ul className="mt-1 ps-4">
                    {analysis.usedElsewhere.map((u) => (
                      <li key={`${u.kind}-${u.id}-${u.projectId}-${u.sourceId}`}>
                        {t(BLOCKER_TEXT[u.kind], {
                          id: u.id,
                          project: u.projectId || '–',
                          source: u.sourceId,
                        })}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <form
                  id={ids.form}
                  className="flex flex-col gap-1"
                  onSubmit={(e) => void submit(e)}>
                  <label htmlFor={ids.confirm} className="text-small text-muted-foreground">
                    {t('project_delete_confirm_title')}:{' '}
                    <span className="text-foreground">{name}</span>
                  </label>
                  <Input
                    id={ids.confirm}
                    autoComplete="off"
                    value={typed}
                    disabled={busy}
                    onChange={(e) => setTyped(e.target.value)}
                  />
                </form>
              )}
            </>
          )}
          {error && (
            <p id={ids.error} role="alert" className="text-small text-destructive">
              {error}
            </p>
          )}
        </DialogBody>
        <DialogFooter className="justify-end gap-2">
          <DialogClose className={roundButtonClass} disabled={busy}>
            {t('btn_cancel')}
          </DialogClose>
          {analysis && !blocked && (
            <button
              type="submit"
              form={ids.form}
              className={cn(roundButtonClass, 'border-destructive text-destructive')}
              disabled={busy || typed.trim() !== name.trim()}>
              {t('project_delete_action')}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
