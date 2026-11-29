// SPDX-License-Identifier: GPL-3.0-or-later
// The account of the signed-in user (docs/auth.md, "Account"), in the login
// dialog: the address and the project memberships, the language of its
// mails, an e-mail change (a code sent to the new address, then confirmed),
// the deletion of the account (the address typed again; refused for root and
// for the last admin of a project, said so), and Log out.
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import type * as React from 'react';

import { Button } from '@/components/ui/button';
import {
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import { LANGUAGE_NAMES, LANGUAGES } from '@/i18n/languages';
import type { MessageKey } from '@/i18n/translate';
import { selectFieldClass } from '@/lib/form';
import { notificationCenter, notify } from '@/notifications';
import { cn } from '@/lib/utils';
import { ROLE_LABEL } from '@/projects/roles';
import { resolveText } from '@/views/model';

import {
  type Account,
  confirmEmail,
  deleteAccount,
  fetchAccount,
  requestEmailCode,
  setAccountLanguage,
} from './account';
import { CODE_INPUT_LENGTH, formatCode } from './code';
import { useSession } from './session';

const ERRORS: Record<string, MessageKey> = {
  email_invalid: 'app_login_email_invalid',
  email_taken: 'app_account_email_taken',
  same_email: 'app_account_same_email',
  too_many_requests: 'app_login_too_many',
  code_invalid: 'app_login_code_invalid',
  confirm_mismatch: 'app_account_confirm_mismatch',
  root: 'app_account_root',
  last_admin: 'app_account_last_admin',
};
const errorText = (code: string): MessageKey => ERRORS[code] ?? 'app_login_unavailable';

export function AccountPanel({ email, onDone }: { email: string; onDone: () => void }) {
  const { t, language } = useI18n();
  const session = useSession();
  const [account, setAccount] = useState<Account | null>(null);
  /** The account could not be read: said, with Retry (each retry a new attempt). */
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** The latest language asked: an older answer is ignored. */
  const languageAsked = useRef(0);
  const [busy, setBusy] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const ids = { error: useId(), lang: useId(), memberships: useId() };

  useEffect(() => {
    let current = true;
    void fetchAccount().then((r) => {
      if (!current) return;
      if (r.ok && r.value) setAccount(r.value);
      setLoadFailed(!r.ok || !r.value);
    });
    return () => {
      current = false;
    };
  }, [email, attempt]);

  const signOut = async () => {
    setBusy(true);
    setSignOutFailed(false);
    const r = await session.signOut();
    setBusy(false);
    if (r.ok) onDone();
    else setSignOutFailed(true);
  };

  return (
    <DialogContent className="sm:max-w-lg" aria-busy={busy || undefined}>
      <DialogHeader>
        <DialogTitle>{t('login_user_status')}</DialogTitle>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-4">
        <DialogDescription>{t('app_login_signed_in_as', { email })}</DialogDescription>
        {account && (
          <>
            <section aria-labelledby={ids.memberships} className="flex flex-col gap-1">
              <h3 id={ids.memberships} className="text-small text-muted-foreground">
                {t('app_account_memberships')}
              </h3>
              {account.memberships.length === 0 ? (
                <p className="text-body">{t('app_account_no_membership')}</p>
              ) : (
                <ul className="flex flex-col gap-0.5">
                  {account.memberships.map((m) => (
                    <li key={m.projectId} className="flex justify-between gap-2 text-body">
                      <span className="min-w-0 truncate" dir="auto">
                        {resolveText(m.title, language).text || m.projectId}
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {m.role in ROLE_LABEL
                          ? t(ROLE_LABEL[m.role as keyof typeof ROLE_LABEL])
                          : m.role}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <div className="flex flex-col gap-1">
              <label htmlFor={ids.lang} className="text-small text-muted-foreground">
                {t('app_account_mail_language')}
              </label>
              <select
                id={ids.lang}
                className={selectFieldClass}
                value={account.language ?? ''}
                onChange={(e) => {
                  const next = e.target.value || null;
                  const before = account.language;
                  const asked = ++languageAsked.current;
                  setAccount({ ...account, language: next });
                  void setAccountLanguage(next).then((r) => {
                    if (r.ok || asked !== languageAsked.current) return;
                    // Refused: back to what is stored.
                    setAccount((a) => (a ? { ...a, language: before } : a));
                    notify({ title: t('app_login_unavailable'), level: 'error', project: null });
                  });
                }}>
                <option value="">{t('app_account_mail_language_default')}</option>
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {LANGUAGE_NAMES[l]}
                  </option>
                ))}
              </select>
            </div>
            <EmailChange onChanged={() => void session.refresh()} />
            <DeleteAccount
              email={account.email}
              titles={Object.fromEntries(
                account.memberships.map((m) => [
                  m.projectId,
                  resolveText(m.title, language).text || m.projectId,
                ]),
              )}
              onDeleted={() => void session.refresh().then(onDone)}
            />
          </>
        )}
        {loadFailed && !account && (
          <div className="flex items-center gap-2">
            <p role="alert" className="text-small text-destructive">
              {t('app_account_load_failed')}
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setAttempt((a) => a + 1)}>
              {t('app_retry')}
            </Button>
          </div>
        )}
        <p id={ids.error} role="alert" className="text-small text-destructive empty:hidden">
          {signOutFailed ? t('app_login_signout_failed') : ''}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button type="button" onClick={onDone}>
          {t('login_cancel')}
        </Button>
        <Button
          type="button"
          disabled={busy}
          onClick={() => void signOut()}
          aria-describedby={signOutFailed ? ids.error : undefined}>
          {t('login_out')}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

/** A disclosure of the panel: one action, folded until asked for. */
function Part({
  title,
  children,
  tone,
}: {
  title: string;
  children: React.ReactNode;
  tone?: 'danger';
}) {
  return (
    <details className="group rounded-sm border border-border px-2 py-1">
      <summary
        className={cn(
          'cursor-pointer py-1 text-body select-none',
          tone === 'danger' && 'text-destructive',
        )}>
        {title}
      </summary>
      <div className="flex flex-col gap-2 py-2">{children}</div>
    </details>
  );
}

/** A new address, a code sent to it, then the code: the address changes. */
function EmailChange({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n();
  const ids = { email: useId(), code: useId(), status: useId() };
  const [next, setNext] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  /** The form swapped (sent, or another address): focus follows to its field. */
  const swapped = useRef(false);
  useEffect(() => {
    if (!swapped.current) return;
    swapped.current = false;
    (sentTo === null ? emailRef : codeRef).current?.focus();
  }, [sentTo]);
  const swap = (to: string | null) => {
    swapped.current = true;
    setSentTo(to);
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    const r = await requestEmailCode(next.trim());
    setBusy(false);
    if (r.ok) {
      swap(next.trim());
      setStatus({ ok: true, text: t('app_account_code_sent', { email: next.trim() }) });
    } else setStatus({ ok: false, text: t(errorText(r.error)) });
  };
  const confirm = async (e: FormEvent) => {
    // Who acted: the answer is theirs even if someone else signs in meanwhile.
    const by = notificationCenter.owner() ?? undefined;
    e.preventDefault();
    if (!sentTo) return;
    setBusy(true);
    setStatus(null);
    const r = await confirmEmail(sentTo, code);
    setBusy(false);
    if (r.ok) {
      swap(null);
      setNext('');
      setCode('');
      notify({
        title: t('app_account_email_changed', { email: r.value }),
        level: 'success',
        project: null,
        owner: by,
      });
      onChanged();
    } else setStatus({ ok: false, text: t(errorText(r.error)) });
  };
  return (
    <Part title={t('app_account_email_change')}>
      {sentTo === null ? (
        <form className="flex flex-col gap-1" onSubmit={(e) => void send(e)}>
          <label htmlFor={ids.email} className="text-small text-muted-foreground">
            {t('app_account_new_email')}
          </label>
          <div className="flex gap-1.5">
            <Input
              ref={emailRef}
              id={ids.email}
              type="email"
              autoComplete="email"
              value={next}
              disabled={busy}
              onChange={(e) => setNext(e.target.value)}
              className="min-w-0 flex-1"
            />
            <Button type="submit" size="sm" disabled={busy || !next.trim()}>
              {t('login_send_pwd')}
            </Button>
          </div>
        </form>
      ) : (
        <form className="flex flex-col gap-1" onSubmit={(e) => void confirm(e)}>
          <label htmlFor={ids.code} className="text-small text-muted-foreground">
            {t('app_account_code_label', { email: sentTo })}
          </label>
          <div className="flex gap-1.5">
            <Input
              ref={codeRef}
              id={ids.code}
              autoComplete="one-time-code"
              spellCheck={false}
              maxLength={CODE_INPUT_LENGTH}
              value={code}
              disabled={busy}
              onChange={(e) => setCode(formatCode(e.target.value))}
              className="min-w-0 flex-1 font-mono"
            />
            <Button type="submit" size="sm" disabled={busy || !code}>
              {t('app_account_email_confirm')}
            </Button>
          </div>
          <button
            type="button"
            className="self-start text-small text-link underline"
            onClick={() => swap(null)}>
            {t('app_account_other_email')}
          </button>
        </form>
      )}
      {/* Done politely, refused at once. */}
      <p id={ids.status} role="status" className="text-small empty:hidden">
        {status?.ok ? status.text : ''}
      </p>
      <p role="alert" className="text-small text-destructive empty:hidden">
        {status && !status.ok ? status.text : ''}
      </p>
    </Part>
  );
}

/** The account deleted, its address typed again; what blocks it said. */
function DeleteAccount({
  email,
  titles,
  onDeleted,
}: {
  email: string;
  titles: Record<string, string>;
  onDeleted: () => void;
}) {
  const { t } = useI18n();
  const ids = { confirm: useId(), status: useId() };
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    // Who acted: the answer is theirs even if someone else signs in meanwhile.
    const by = notificationCenter.owner() ?? undefined;
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await deleteAccount(typed.trim());
    setBusy(false);
    if (r.ok) {
      notify({ title: t('app_account_deleted'), level: 'success', project: null, owner: by });
      onDeleted();
      return;
    }
    const text = t(errorText(r.error));
    setError(
      r.projects?.length ? `${text} ${r.projects.map((p) => titles[p] ?? p).join(', ')}` : text,
    );
  };
  const matches = typed.trim().toLowerCase() === email.toLowerCase();
  return (
    <Part title={t('app_account_delete')} tone="danger">
      <p className="text-body">{t('app_account_delete_text')}</p>
      <form className="flex flex-col gap-1" onSubmit={(e) => void submit(e)}>
        <label htmlFor={ids.confirm} className="text-small text-muted-foreground">
          {t('app_account_delete_confirm', { email })}
        </label>
        <div className="flex gap-1.5">
          <Input
            id={ids.confirm}
            autoComplete="off"
            value={typed}
            disabled={busy}
            onChange={(e) => setTyped(e.target.value)}
            aria-describedby={error ? ids.status : undefined}
            className="min-w-0 flex-1"
          />
          <Button type="submit" size="sm" variant="destructive" disabled={busy || !matches}>
            {t('app_account_delete_action')}
          </Button>
        </div>
      </form>
      <p id={ids.status} role="alert" className="text-small text-destructive empty:hidden">
        {error ?? ''}
      </p>
    </Part>
  );
}
