// SPDX-License-Identifier: GPL-3.0-or-later
// Role manager (docs/projects.md, "Members"), rebuilt from the legacy role
// matrix: one row per member, one checkbox per role, the recap of the
// changes before they are saved, and an existing account added by its
// address. Admins only (the API checks it again).
import { useContext, useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { SessionContext } from '@/auth/session';
import { Checkbox } from '@/components/ui/checkbox';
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

import {
  changesOf,
  type Column,
  COLUMNS,
  createMembersApi,
  type Member,
  memberErrorKey,
  type MembersApi,
  rebase,
  ticked,
  toggle,
} from './members';

export interface MembersDialogProps {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** After a save: the caller's own role may have changed. */
  onSaved?: () => void;
  api?: MembersApi;
}

export function MembersDialog({ projectId, open, onOpenChange, onSaved, api }: MembersDialogProps) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="h-[min(48rem,calc(100dvh-2rem))] overflow-hidden sm:max-w-3xl"
        aria-describedby={undefined}>
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{t('project_roles_matrix_title')}</DialogTitle>
        </DialogHeader>
        {open && <Matrix key={projectId} projectId={projectId} onSaved={onSaved} api={api} />}
      </DialogContent>
    </Dialog>
  );
}

const COLUMN_LABEL: Record<Column, MessageKey> = {
  contact: 'project_role_contact',
  admin: 'project_role_admin',
  publisher: 'project_role_publisher',
  member: 'project_role_member',
};

const noSubscribe = () => () => {};

function Matrix({
  projectId,
  onSaved,
  api: given,
}: {
  projectId: string;
  onSaved?: () => void;
  api?: MembersApi;
}) {
  const { t, language } = useI18n();
  const [api] = useState(() => given ?? createMembersApi());
  const session = useContext(SessionContext);
  const me = useSyncExternalStore(session?.subscribe ?? noSubscribe, () => {
    const s = session?.getSnapshot();
    return s?.status === 'signed_in' ? s.user.id : null;
  });
  const [saved, setSaved] = useState<Member[] | null>(null);
  const [draft, setDraft] = useState<Member[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [email, setEmail] = useState('');
  const ids = { filter: useId(), add: useId(), recap: useId() };

  useEffect(() => {
    let current = true;
    void api.list(projectId).then((r) => {
      if (!current) return;
      if (r.ok) {
        setSaved(r.members);
        setDraft(r.members);
      } else setLoadError(true);
    });
    return () => {
      current = false;
    };
  }, [api, projectId]);

  const { changes, summary } = useMemo(() => changesOf(saved ?? [], draft), [saved, draft]);
  const shown = useMemo(() => {
    const q = filter.trim().toLocaleLowerCase(language);
    return q ? draft.filter((m) => m.email.toLocaleLowerCase(language).includes(q)) : draft;
  }, [draft, filter, language]);

  if (!saved) {
    return (
      <DialogBody className="items-center justify-center text-title text-muted-foreground">
        {loadError ? t('app_members_load_error') : t('search_results_loading')}
      </DialogBody>
    );
  }

  const changed = new Set(changes.map((c) => c.userId));
  // An admin never removes their own admin role (legacy): their admin and lower cells stay.
  const locked = (m: Member, c: Column) =>
    m.id === me && saved.some((s) => s.id === me && s.role === 'admin') && c !== 'contact';

  const recapLine = (added: Column[], removed: Column[]) =>
    [
      added.length > 0
        ? `${t('role_added')} ${added.map((c) => t(COLUMN_LABEL[c])).join(', ')}`
        : '',
      removed.length > 0
        ? `${t('role_removed')} ${removed.map((c) => t(COLUMN_LABEL[c])).join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('; ');

  const save = async () => {
    // Who acted: the answer is theirs even if someone else signs in meanwhile.
    const by = notificationCenter.owner() ?? undefined;
    setBusy(true);
    setMessage(null);
    const r = await api.update(projectId, changes);
    setBusy(false);
    if (r.ok) {
      setSaved(r.members);
      setDraft(r.members);
      notify({
        title: t('project_roles_saved_successfully'),
        level: 'success',
        project: projectId,
        owner: by,
      });
      onSaved?.();
    } else setMessage(t(memberErrorKey(r.error) as MessageKey));
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const address = email.trim();
    if (!address) return;
    setBusy(true);
    setMessage(null);
    const r = await api.add(projectId, address);
    setBusy(false);
    if (r.ok) {
      // The whole list from the API; the edits in progress stay where it still agrees.
      setDraft(rebase(saved, draft, r.members));
      setSaved(r.members);
      setEmail('');
      setMessage(t('app_members_added', { email: address }));
    } else setMessage(t(memberErrorKey(r.error) as MessageKey));
  };

  return (
    <>
      <div className="flex flex-col gap-3 border-b border-border px-4 pb-3">
        <p className="text-small text-muted-foreground">{t('project_roles_matrix_info')}</p>
        <form className="flex flex-col gap-1" onSubmit={(e) => void add(e)}>
          <label htmlFor={ids.add} className="text-small text-muted-foreground">
            {t('app_members_add_label')}
          </label>
          <div className="flex gap-2">
            <Input
              id={ids.add}
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('email')}
            />
            <button type="submit" className={roundButtonClass} disabled={busy || !email.trim()}>
              {t('btn_add')}
            </button>
          </div>
        </form>
        <Input
          id={ids.filter}
          type="search"
          aria-label={t('app_members_filter')}
          placeholder={t('app_members_filter')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      <DialogBody className="p-0">
        {draft.length === 0 ? (
          <p className="p-12 text-center text-title text-muted-foreground">
            {t('project_roles_no_users')}
          </p>
        ) : (
          <table className="w-full border-collapse text-small">
            <caption className="sr-only">{t('project_roles_matrix_title')}</caption>
            <thead className="sticky top-0 z-10 bg-surface-faded">
              <tr>
                <th scope="col" className="px-4 py-2 text-start font-normal">
                  {t('email')}
                </th>
                {COLUMNS.map((c) => (
                  <th key={c} scope="col" className="w-20 px-2 py-2 text-center font-normal">
                    {t(COLUMN_LABEL[c])}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((m) => (
                <tr
                  key={m.id}
                  data-changed={changed.has(m.id) || undefined}
                  className="border-t border-border data-changed:bg-surface-contrast">
                  <th
                    scope="row"
                    className="max-w-0 truncate px-4 py-1.5 text-start font-normal"
                    title={m.email}>
                    {m.email}
                  </th>
                  {COLUMNS.map((c) => (
                    <td key={c} className="px-2 py-1.5 text-center">
                      <Checkbox
                        aria-label={t('app_members_cell', {
                          role: t(COLUMN_LABEL[c]),
                          email: m.email,
                        })}
                        checked={ticked(m, c)}
                        disabled={busy || locked(m, c)}
                        onCheckedChange={(v) => setDraft((d) => toggle(d, m.id, c, v === true))}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </DialogBody>
      <DialogFooter className="flex-col items-stretch gap-2">
        {summary.length > 0 && (
          <section aria-labelledby={ids.recap} className="max-h-32 overflow-y-auto text-small">
            <h3 id={ids.recap} className="text-small text-muted-foreground">
              {t('project_roles_changes_summary')}
            </h3>
            <ul className="mt-1 flex flex-col gap-0.5">
              {summary.map((s) => (
                <li key={s.email}>
                  <span className="text-foreground">{s.email}</span>:{' '}
                  {recapLine(s.added, s.removed)}
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="flex items-center justify-between gap-3">
          <p role="status" className="min-w-0 text-small">
            {message ?? ''}
          </p>
          <div className="flex shrink-0 gap-2">
            <DialogClose className={roundButtonClass}>{t('btn_close')}</DialogClose>
            <button
              type="button"
              className={cn(roundButtonClass, 'border-ring')}
              disabled={busy || changes.length === 0}
              onClick={() => void save()}>
              {t('app_members_save', { count: changes.length })}
            </button>
          </div>
        </div>
      </DialogFooter>
    </>
  );
}
