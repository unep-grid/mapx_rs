// SPDX-License-Identifier: GPL-3.0-or-later
// Login by email code (docs/auth.md) in the MapX modal (board 04): title bar,
// body, footer actions. Signed out: the email step, then the code step for
// the address the code was sent to. Signed in: the user status with Log out.
// The trigger sits in the dialog root, so focus returns to it on close.
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';

import { CODE_INPUT_LENGTH, formatCode } from './code';
import { type LoginError, type Result, useSession } from './session';

const ERROR_TEXT: Record<LoginError, MessageKey> = {
  email_invalid: 'app_login_email_invalid',
  too_many_requests: 'app_login_too_many',
  mail_failed: 'login_pwd_mail_sent_error',
  code_invalid: 'app_login_code_invalid',
  unavailable: 'app_login_unavailable',
};

export interface LoginDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The opener, rendered as the dialog trigger; none when opened from elsewhere. */
  children?: ReactNode;
  /** Address to start with (an invitation names it). */
  email?: string;
}

export function LoginDialog({ open, onOpenChange, children, email }: LoginDialogProps) {
  const session = useSession();
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const close = () => onOpenChange(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      {open && (state.status === 'signed_in' ? <UserStatus email={state.user.email} onDone={close} /> : <SignIn onDone={close} initialEmail={email} />)}
    </Dialog>
  );
}

function ErrorLine({ id, error }: { id: string; error: LoginError | 'signout' | null }) {
  const { t } = useI18n();
  const text = error === 'signout' ? t('app_login_signout_failed') : error ? t(ERROR_TEXT[error]) : '';
  return (
    <p id={id} role="alert" className="text-small text-destructive empty:hidden">
      {text}
    </p>
  );
}

function SignIn({ onDone, initialEmail = '' }: { onDone: () => void; initialEmail?: string }) {
  const { t, language } = useI18n();
  const session = useSession();
  const [email, setEmail] = useState(initialEmail);
  /** Address the code was sent to: the code step is bound to it. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<LoginError | null>(null);
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  /** Field to focus once the step it belongs to has rendered (a counter, so a resend refocuses). */
  const [focusTo, setFocusTo] = useState<{ field: 'code' | 'email'; n: number } | null>(null);
  useEffect(() => {
    if (focusTo) (focusTo.field === 'code' ? codeRef : emailRef).current?.focus();
  }, [focusTo]);
  const ids = { email: useId(), code: useId(), error: useId(), hint: useId() };

  const run = async (action: () => Promise<Result>, then: () => void) => {
    setBusy(true);
    setError(null);
    const r = await action();
    setBusy(false);
    if (r.ok) then();
    else setError(r.error);
  };

  const sendCode = (to: string) =>
    run(
      () => session.requestCode(to, language),
      () => {
        setSentTo(to);
        setCode('');
        setFocusTo((f) => ({ field: 'code', n: (f?.n ?? 0) + 1 }));
      },
    );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (sentTo === null) void sendCode(email.trim());
    else void run(() => session.signIn(sentTo, code, language), onDone);
  };

  const otherEmail = () => {
    setSentTo(null);
    setError(null);
    setFocusTo((f) => ({ field: 'email', n: (f?.n ?? 0) + 1 }));
  };

  const describedBy = [ids.hint, error ? ids.error : ''].filter(Boolean).join(' ');

  return (
    <DialogContent
      className="sm:max-w-md"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        emailRef.current?.focus();
      }}
    >
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-col" aria-busy={busy || undefined}>
        <DialogHeader>
          <DialogTitle>{t('login_title')}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {sentTo === null ? (
            <>
              <DialogDescription>
                <span id={ids.hint}>{t('login_subtitle')}</span>
              </DialogDescription>
              <label htmlFor={ids.email} className="text-small">
                {t('login_email')}
              </label>
              <Input
                ref={emailRef}
                id={ids.email}
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                required
                readOnly={busy}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={error === 'email_invalid' || undefined}
                aria-describedby={describedBy}
              />
              <p className="text-meta text-muted-foreground">{t('login_info_box')}</p>
            </>
          ) : (
            <>
              <DialogDescription>
                <span id={ids.hint}>{t('login_pwd_mail_sent')}</span>
              </DialogDescription>
              <p className="text-small break-all" dir="ltr">
                {sentTo}
              </p>
              <label htmlFor={ids.code} className="text-small">
                {t('login_insert_pwd')}
              </label>
              <Input
                ref={codeRef}
                id={ids.code}
                name="code"
                autoComplete="one-time-code"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                placeholder="XXX-XXX-XXX-XXX-XXX"
                dir="ltr"
                required
                readOnly={busy}
                value={code}
                onChange={(e) => setCode(formatCode(e.target.value))}
                aria-invalid={error === 'code_invalid' || undefined}
                aria-describedby={describedBy}
                className="tracking-wider tabular-nums"
              />
            </>
          )}
          <ErrorLine id={ids.error} error={error} />
        </DialogBody>
        <DialogFooter>
          {sentTo === null ? (
            <>
              <Button type="button" onClick={onDone}>
                {t('login_cancel')}
              </Button>
              <Button type="submit" disabled={busy}>
                {t('login_send_pwd')}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" disabled={busy} onClick={otherEmail}>
                {t('app_login_other_email')}
              </Button>
              <Button type="button" disabled={busy} onClick={() => void sendCode(sentTo)}>
                {t('app_login_resend')}
              </Button>
              <Button type="submit" disabled={busy || code.length !== CODE_INPUT_LENGTH}>
                {t('login_title')}
              </Button>
            </>
          )}
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function UserStatus({ email, onDone }: { email: string; onDone: () => void }) {
  const { t } = useI18n();
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const errorId = useId();
  const signOut = async () => {
    setBusy(true);
    setFailed(false);
    const r = await session.signOut();
    setBusy(false);
    if (r.ok) onDone();
    else setFailed(true);
  };
  return (
    <DialogContent className="sm:max-w-md" aria-busy={busy || undefined}>
      <DialogHeader>
        <DialogTitle>{t('login_user_status')}</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <DialogDescription>{t('app_login_signed_in_as', { email })}</DialogDescription>
        <ErrorLine id={errorId} error={failed ? 'signout' : null} />
      </DialogBody>
      <DialogFooter>
        <Button type="button" onClick={onDone}>
          {t('login_cancel')}
        </Button>
        <Button type="button" disabled={busy} onClick={() => void signOut()} aria-describedby={failed ? errorId : undefined}>
          {t('login_out')}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
