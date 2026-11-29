// SPDX-License-Identifier: GPL-3.0-or-later
// "Add a new project" (docs/projects.md, "Creation"), as the legacy project
// manager: an English name, then the new project opens.
import { useId, useState } from 'react';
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
import { notificationCenter, notify } from '@/notifications';
import { cn } from '@/lib/utils';

import { createErrorKey, createProject, type CreateResult } from './create';
import { useProjectStore } from './store';

export interface CreateProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  create?: (name: string) => Promise<CreateResult>;
}

export function CreateProjectDialog({
  open,
  onOpenChange,
  create = (name) => createProject(name),
}: CreateProjectDialogProps) {
  const { t } = useI18n();
  const store = useProjectStore();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { name: useId(), error: useId(), form: useId() };

  const submit = async (e: React.FormEvent) => {
    // Who acted: the answer is theirs even if someone else signs in meanwhile.
    const by = notificationCenter.owner() ?? undefined;
    e.preventDefault();
    const value = name.trim();
    if (!value || busy) return;
    // Characters as the API counts them (not UTF-16 units).
    if (Array.from(value).length > 50 || Array.from(value).length < 3) {
      setError(t('project_manage_name_not_in_range'));
      return;
    }
    setBusy(true);
    setError(null);
    const r = await create(value);
    setBusy(false);
    if (!r.ok) {
      setError(t(createErrorKey(r.error) as MessageKey));
      return;
    }
    setName('');
    onOpenChange(false);
    const opened = await store.switchTo(r.project.id);
    if (!opened) {
      notify({
        title: t('app_project_created_not_opened', { name: value }),
        level: 'success',
        project: null,
        owner: by,
      });
      return;
    }
    if (store.getSnapshot().listStatus !== 'idle') void store.loadList();
    notify({
      title: t('app_project_created', { name: value }),
      level: 'success',
      project: null,
      owner: by,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        // A creation on its way finishes before the dialog closes.
        if (busy) return;
        if (!o) setError(null);
        onOpenChange(o);
      }}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{t('project_manage_create_title')}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <form id={ids.form} className="flex flex-col gap-1" onSubmit={(e) => void submit(e)}>
            <label htmlFor={ids.name} className="text-small text-muted-foreground">
              {t('project_manage_create_label')}
            </label>
            <Input
              id={ids.name}
              value={name}
              disabled={busy}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? ids.error : undefined}
              onChange={(e) => setName(e.target.value)}
            />
            {error && (
              <p id={ids.error} role="alert" className="text-small text-destructive">
                {error}
              </p>
            )}
          </form>
        </DialogBody>
        <DialogFooter className="justify-end gap-2">
          <DialogClose className={roundButtonClass} disabled={busy}>
            {t('btn_cancel')}
          </DialogClose>
          <button
            type="submit"
            form={ids.form}
            className={cn(roundButtonClass, 'border-ring')}
            disabled={busy || name.trim().length === 0}>
            {t('project_manage_btn_create')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
