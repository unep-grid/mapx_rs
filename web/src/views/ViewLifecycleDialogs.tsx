// SPDX-License-Identifier: GPL-3.0-or-later
// Creating and deleting a view (docs/views.md, "Creating and deleting
// views"; legacy Toolbox "Create a new view" and the action bar "Delete"):
// short confirmations, in the shared dialog. Created, the list reads the
// project again and the view's editor window opens; deleted, its windows
// close and the list reads it again.
import { useId, useState } from 'react';

import { SelectField, TextField } from '@/components/form-fields';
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
import { roundButtonClass } from '@/lib/form';
import { cn } from '@/lib/utils';
import { notify } from '@/notifications';

import { createView, deleteView } from './edit';
import type { ItemType } from './types';

const ERRORS: Record<string, 'app_view_edit_title_required' | 'app_view_edit_too_long'> = {
  title_required: 'app_view_edit_title_required',
  too_long: 'app_view_edit_too_long',
};

export function NewViewDialog({
  project,
  open,
  onOpenChange,
  developer,
  onCreated,
  create = createView,
}: {
  project: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Custom code views are for developers. */
  developer: boolean;
  onCreated: (id: string) => void;
  create?: typeof createView;
}) {
  const { t, language } = useI18n();
  const formId = useId();
  const [type, setType] = useState<ItemType>('vt');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const types: ItemType[] = developer ? ['vt', 'rt', 'sm', 'cc'] : ['vt', 'rt', 'sm'];
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!title.trim()) {
      setError(t('app_view_edit_title_required'));
      return;
    }
    setBusy(true);
    const res = await create(project, type, { [language]: title.trim() });
    setBusy(false);
    if (res.ok) {
      notify({ title: t('app_view_new_created', { title: title.trim() }), level: 'success' });
      setTitle('');
      setError(null);
      onOpenChange(false);
      onCreated(res.id);
      return;
    }
    const key = ERRORS[res.error];
    setError(key ? t(key) : t('app_view_new_failed'));
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{t('btn_add_view')}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <form
            id={formId}
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => void submit(e)}>
            <SelectField
              label={t('view_type_select')}
              value={type}
              onChange={(v) => setType(types.find((k) => k === v) ?? 'vt')}>
              {types.map((k) => (
                <option key={k} value={k}>
                  {t(k)}
                </option>
              ))}
            </SelectField>
            <TextField
              label={t('view_title')}
              value={title}
              onChange={(v) => {
                setTitle(v);
                setError(null);
              }}
              error={error ?? undefined}
              hint={t('app_view_new_draft')}
              required
            />
          </form>
        </DialogBody>
        <DialogFooter className="justify-end gap-2">
          <DialogClose className={roundButtonClass}>{t('btn_cancel')}</DialogClose>
          <button
            type="submit"
            form={formId}
            className={cn(roundButtonClass, 'border-ring')}
            disabled={busy}>
            {t('app_view_new_create')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteViewDialog({
  project,
  view,
  title,
  open,
  onOpenChange,
  onDeleted,
  remove = deleteView,
}: {
  project: string;
  view: string;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
  remove?: typeof deleteView;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const confirm = async () => {
    setBusy(true);
    const ok = await remove(project, view);
    setBusy(false);
    if (ok) {
      notify({ title: t('app_view_deleted', { title }), level: 'success' });
      onOpenChange(false);
      onDeleted();
      return;
    }
    setFailed(true);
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
          <DialogTitle className="text-title">{t('app_view_delete_title', { title })}</DialogTitle>
        </DialogHeader>
        <DialogBody className="text-body">
          <p>{t('app_view_delete_text')}</p>
        </DialogBody>
        <DialogFooter className="items-center justify-between gap-3">
          <p role="status" className={cn('min-w-0 text-small', failed && 'text-destructive')}>
            {failed ? t('app_view_delete_failed', { title }) : ''}
          </p>
          <div className="flex shrink-0 gap-2">
            {/* Cancel first: the safe choice has the focus. */}
            <DialogClose className={roundButtonClass}>{t('btn_cancel')}</DialogClose>
            <button
              type="button"
              className={cn(roundButtonClass, 'border-destructive text-destructive')}
              disabled={busy}
              onClick={() => void confirm()}>
              {t('app_view_delete_action')}
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
