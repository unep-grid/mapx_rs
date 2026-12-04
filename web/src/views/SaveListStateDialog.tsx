// SPDX-License-Identifier: GPL-3.0-or-later
// "Save views list state" (toolbox, admins; legacy `tools_project_views_state.R`):
// the order and groups of the views list, as shown now, become the project's
// for everyone (docs/views.md, "List order").
import { useContext, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useI18n } from '@/i18n/context';
import { notificationCenter, notify } from '@/notifications';
import { cn } from '@/lib/utils';

import type { ListStore } from './list-store';
import { saveViewsState } from './source';
import { ViewsContext } from './store';

export interface SaveListStateDialogProps {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  save?: typeof saveViewsState;
}

const noSubscribe = () => () => {};

export function SaveListStateDialog({
  projectId,
  open,
  onOpenChange,
  save = saveViewsState,
}: SaveListStateDialogProps) {
  const { t } = useI18n();
  const views = useContext(ViewsContext);
  const list: ListStore | null = views && views.project === projectId ? views.list : null;
  const snapshot = useSyncExternalStore(
    list?.subscribe ?? noSubscribe,
    () => list?.getSnapshot() ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const localIds = new Set((views?.views ?? []).filter((v) => v.local).map((v) => v.id));
  const projectState = snapshot
    ? snapshot.state.filter(
        (e) => e.type !== 'item' || (!localIds.has(e.id) && !e.id.startsWith('MX-GJ-')),
      )
    : [];
  const groups = projectState.filter((e) => e.type === 'group').length;
  const items = projectState.length - groups;

  const submit = async () => {
    // Who acted: the answer is theirs even if someone else signs in meanwhile.
    const by = notificationCenter.owner() ?? undefined;
    if (!list || !snapshot || busy) return;
    setBusy(true);
    setFailed(false);
    const state = projectState;
    const ok = await save(projectId, state).catch(() => false);
    setBusy(false);
    if (!ok) {
      setFailed(true);
      return;
    }
    list.saved(state);
    onOpenChange(false);
    notify({ title: t('app_list_state_saved'), level: 'success', project: projectId, owner: by });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setFailed(false);
        onOpenChange(o);
      }}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{t('btn_show_project_views_states')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-2 text-body">
          <p>{t('app_list_state_save_text')}</p>
          <p className="text-small text-muted-foreground">
            {snapshot
              ? t('app_list_state_counts', { views: items, groups })
              : t('app_list_state_unavailable')}
          </p>
        </DialogBody>
        <DialogFooter>
          <div className="flex shrink-0 gap-2">
            <DialogClose asChild>
              <Button type="button">{t('btn_close')}</Button>
            </DialogClose>
            <Button
              type="button"
              variant="primary"
              disabled={busy || !snapshot}
              onClick={() => void submit()}>
              {t('btn_save')}
            </Button>
          </div>
          <p
            role="status"
            className={cn('ms-auto min-w-0 text-small', failed && 'text-destructive')}>
            {failed ? t('app_list_state_save_failed') : ''}
          </p>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
