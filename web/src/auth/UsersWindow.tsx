// SPDX-License-Identifier: GPL-3.0-or-later
// Root user management (docs/auth.md, "Users"), in the shared floating
// window: the accounts by address, searched as you type, with their projects
// count, last visit and flags (root, creator, disabled, not validated);
// each can be disabled or enabled, or deleted after a confirmation in its
// row. Root accounts (configuration) offer neither.
import { useEffect, useId, useRef, useState } from 'react';

import { FloatingWindow } from '@/components/floating-window';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { notificationCenter, notify } from '@/notifications';
import { cn } from '@/lib/utils';

import { deleteUser, listUsers, setUserDisabled, type UserRow } from './users';

const PAGE = 50;
const REFUSED: Record<string, MessageKey> = {
  root: 'app_account_root',
  last_admin: 'app_users_last_admin',
};

export function UsersWindow({ onClose }: { onClose: () => void }) {
  const { t, language } = useI18n();
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<UserRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<ReadonlySet<number>>(() => new Set());
  /** The row asking "Delete?" (one at a time). */
  const [confirming, setConfirming] = useState<number | null>(null);
  const [generation, setGeneration] = useState(0);
  const searchId = useId();
  const questionId = useId();
  const latest = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  /** Each row's Delete button, to come back to after a cancel. */
  const deleteButtons = useRef(new Map<number, HTMLButtonElement>());
  /** Where focus goes once the rows change: a row's first action, or the search box. */
  const focusAfter = useRef<{ id: number | null } | null>(null);
  // The confirmation, once drawn, takes the focus.
  useEffect(() => {
    if (confirming !== null)
      document
        .querySelector<HTMLElement>(`[data-user-id="${confirming}"] [data-slot="confirm-delete"]`)
        ?.focus();
  }, [confirming]);
  useEffect(() => {
    const want = focusAfter.current;
    if (!want) return;
    focusAfter.current = null;
    const row =
      want.id === null
        ? null
        : document.querySelector<HTMLElement>(`[data-user-id="${want.id}"] button`);
    (row ?? searchRef.current)?.focus();
  });

  // As you type (a quarter of a second after the last key), from the first page.
  useEffect(() => {
    const call = ++latest.current;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void listUsers(query.trim(), 0, PAGE, abort.signal).then((r) => {
        if (call !== latest.current) return;
        setFailed(!r.ok || !r.value);
        if (r.ok && r.value) {
          setRows(r.value.users);
          setTotal(r.value.total);
        }
      });
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, generation]);

  const more = () => {
    const call = latest.current;
    void listUsers(query.trim(), rows.length, PAGE).then((r) => {
      if (call !== latest.current) return;
      setFailed(!r.ok || !r.value);
      if (!r.ok || !r.value) return;
      const page = r.value;
      setRows((all) => [...all, ...page.users.filter((u) => !all.some((a) => a.id === u.id))]);
      setTotal(page.total);
    });
  };

  const withBusy = async (id: number, run: () => Promise<void>) => {
    setBusy((b) => new Set(b).add(id));
    await run();
    setBusy((b) => {
      const next = new Set(b);
      next.delete(id);
      return next;
    });
  };

  const toggle = (u: UserRow) =>
    void withBusy(u.id, async () => {
      // Who acted: the answer is theirs even if someone else signs in meanwhile.
      const by = notificationCenter.owner() ?? undefined;
      const r = await setUserDisabled(u.id, !u.isDisabled);
      if (!r.ok) {
        notify({
          title: t(REFUSED[r.error] ?? 'app_login_unavailable'),
          level: 'error',
          project: null,
          owner: by,
        });
        return;
      }
      setRows((all) => all.map((x) => (x.id === u.id ? { ...x, isDisabled: r.value } : x)));
      notify({
        title: t(r.value ? 'app_users_disabled' : 'app_users_enabled', { email: u.email }),
        level: 'success',
        project: null,
        owner: by,
      });
    });

  const remove = (u: UserRow) =>
    void withBusy(u.id, async () => {
      // Who acted: the answer is theirs even if someone else signs in meanwhile.
      const by = notificationCenter.owner() ?? undefined;
      const r = await deleteUser(u.id);
      setConfirming(null);
      if (!r.ok) {
        const text = t(REFUSED[r.error] ?? 'app_login_unavailable');
        notify({
          title: r.projects?.length ? `${text} ${r.projects.join(', ')}` : text,
          level: 'error',
          project: null,
          owner: by,
        });
        return;
      }
      notify({
        title: t('app_users_deleted', { email: u.email }),
        level: 'success',
        project: null,
        owner: by,
      });
      // Out of the list where it was (pages loaded kept); focus to the next row.
      const at = rows.findIndex((x) => x.id === u.id);
      const next = rows[at + 1] ?? rows[at - 1];
      focusAfter.current = { id: next && next.id !== u.id ? next.id : null };
      setRows((all) => all.filter((x) => x.id !== u.id));
      setTotal((n) => (n === null ? n : Math.max(0, n - 1)));
    });

  const vw = typeof window === 'undefined' ? 1200 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(language) : '–');
  return (
    <FloatingWindow
      title={t('app_users_manage')}
      aside={total === null ? undefined : t('app_users_count', { count: total })}
      onClose={onClose}
      initial={{
        x: Math.max(15, Math.round(vw * 0.3)),
        y: 60,
        width: Math.min(860, vw - 30),
        height: Math.round(vh * 0.7),
      }}
      minWidth={360}
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          {t('btn_close')}
        </Button>
      }
      data-slot="users-window">
      <div className="flex h-full min-h-0 flex-col gap-2 p-2.5">
        <label htmlFor={searchId} className="sr-only">
          {t('app_users_search')}
        </label>
        <Input
          ref={searchRef}
          id={searchId}
          type="search"
          placeholder={t('app_users_search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {failed && (
          <div className="flex items-center gap-2">
            <p role="alert" className="text-small text-destructive">
              {t('app_users_load_failed')}
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setGeneration((g) => g + 1)}>
              {t('app_retry')}
            </Button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full table-fixed border-collapse text-small">
            <caption className="sr-only">{t('app_users_manage')}</caption>
            {/* The address gets the room; the actions keep theirs. */}
            <colgroup>
              <col />
              <col className="w-16" />
              <col className="w-24" />
              <col className="w-28" />
              <col className="w-44" />
            </colgroup>
            <thead className="sticky top-0 bg-background text-start text-muted-foreground">
              <tr>
                <th scope="col" className="px-1 py-1 text-start font-normal">
                  {t('email')}
                </th>
                <th scope="col" className="px-1 py-1 text-end font-normal">
                  {t('app_users_projects')}
                </th>
                <th scope="col" className="px-1 py-1 text-start font-normal">
                  {t('app_users_last_visit')}
                </th>
                <th scope="col" className="px-1 py-1 text-start font-normal">
                  {t('app_users_status')}
                </th>
                <th scope="col" className="px-1 py-1 text-end font-normal">
                  {t('app_users_actions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr
                  key={u.id}
                  data-user-id={u.id}
                  className={cn('border-t border-border', u.isDisabled && 'text-muted-foreground')}>
                  <th scope="row" className="px-1 py-1 text-start font-normal break-all" dir="ltr">
                    {u.email}
                  </th>
                  <td className="px-1 py-1 text-end tabular-nums">{u.projects}</td>
                  <td className="px-1 py-1 whitespace-nowrap">{date(u.lastVisitAt)}</td>
                  <td className="px-1 py-1">
                    {[
                      u.isRoot && t('app_users_root'),
                      u.isProjectCreator && !u.isRoot && t('app_users_creator'),
                      u.isDisabled && t('app_users_disabled_flag'),
                      !u.isValidated && t('app_users_not_validated'),
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </td>
                  <td className="px-1 py-1">
                    {!u.isRoot && (
                      <div className="flex justify-end gap-1">
                        {confirming === u.id ? (
                          <>
                            <span id={`${questionId}-${u.id}`} className="self-center">
                              {t('app_users_confirm_delete')}
                            </span>
                            {/* Focus moves here when asked; the question is its description. */}
                            <Button
                              size="sm"
                              variant="destructive"
                              data-slot="confirm-delete"
                              disabled={busy.has(u.id)}
                              onClick={() => remove(u)}
                              aria-label={`${t('app_users_delete')}: ${u.email}`}
                              aria-describedby={`${questionId}-${u.id}`}>
                              {t('app_users_delete')}
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setConfirming(null);
                                // Back to the row's Delete once it is drawn again.
                                requestAnimationFrame(() =>
                                  deleteButtons.current.get(u.id)?.focus(),
                                );
                              }}>
                              {t('login_cancel')}
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              aria-busy={busy.has(u.id) || undefined}
                              disabled={busy.has(u.id)}
                              onClick={() => toggle(u)}
                              aria-label={`${t(u.isDisabled ? 'app_users_enable' : 'app_users_disable')}: ${u.email}`}>
                              {t(u.isDisabled ? 'app_users_enable' : 'app_users_disable')}
                            </Button>
                            <Button
                              ref={(el) => {
                                if (el) deleteButtons.current.set(u.id, el);
                                else deleteButtons.current.delete(u.id);
                              }}
                              size="sm"
                              variant="ghost"
                              className="text-destructive"
                              onClick={() => setConfirming(u.id)}
                              aria-label={`${t('app_users_delete')}: ${u.email}`}>
                              {t('app_users_delete')}
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {total !== null && rows.length < total && (
            <Button variant="secondary" size="sm" className="mx-auto mt-2 block" onClick={more}>
              {t('app_users_more')}
            </Button>
          )}
        </div>
      </div>
    </FloatingWindow>
  );
}
