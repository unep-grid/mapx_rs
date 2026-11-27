// SPDX-License-Identifier: GPL-3.0-or-later
// Login by email code (docs/auth.md) in the MapX modal (board 04): title bar,
// body, footer actions. Signed out: the email step, then the code step.
// Signed in: the user status with Log out.
import { type FormEvent, useId, useRef, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';

import { type LoginError, useSession } from './session';

const ERROR_TEXT: Record<LoginError, MessageKey> = {
  email_invalid: 'app_login_email_invalid',
  too_many_requests: 'app_login_too_many',
  mail_failed: 'login_pwd_mail_sent_error',
  code_invalid: 'app_login_code_invalid',
  code_expired: 'app_login_code_expired',
  code_locked: 'app_login_code_locked',
  unavailable: 'app_login_unavailable',
};

type Step = 'email' | 'code';

export interface LoginDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LoginDialog({ open, onOpenChange }: LoginDialogProps) {
  const session = useSession();
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (state.status === 'signed_in' ? <UserStatus email={state.user.email} onDone={() => onOpenChange(false)} /> : <SignIn onDone={() => onOpenChange(false)} />)}
    </Dialog>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const { t, language } = useI18n();
  const session = useSession();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<LoginError | null>(null);
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const ids = { email: useId(), code: useId(), error: useId(), hint: useId() };

  const run = async (action: () => Promise<{ ok: true } | { ok: false; error: LoginError }>, then: () => void) => {
    setBusy(true);
    setError(null);
    const r = await action();
    setBusy(false);
    if (r.ok) then();
    else setError(r.error);
  };

  const sendCode = () =>
    run(
      () => session.requestCode(email, language),
      () => {
        setStep('code');
        setCode('');
        requestAnimationFrame(() => codeRef.current?.focus());
      },
    );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (step === 'email') void sendCode();
    else void run(() => session.signIn(email, code, language), onDone);
  };

  const otherEmail = () => {
    setStep('email');
    setError(null);
    requestAnimationFrame(() => emailRef.current?.focus());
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
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
        <DialogHeader>
          <DialogTitle>{t('login_title')}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {step === 'email' ? (
            <>
              <DialogDescription id={ids.hint}>{t('login_subtitle')}</DialogDescription>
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
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={error === 'email_invalid' || undefined}
                aria-describedby={describedBy}
              />
              <p className="text-meta text-muted-foreground">{t('login_info_box')}</p>
            </>
          ) : (
            <>
              <DialogDescription id={ids.hint}>{t('login_pwd_mail_sent')}</DialogDescription>
              <p className="text-small break-all" dir="ltr">
                {email.trim()}
              </p>
              <label htmlFor={ids.code} className="text-small">
                {t('login_insert_pwd')}
              </label>
              <Input
                ref={codeRef}
                id={ids.code}
                name="code"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                dir="ltr"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                aria-invalid={(error !== null && error.startsWith('code_')) || undefined}
                aria-describedby={describedBy}
                className="tracking-[0.3em] tabular-nums"
              />
            </>
          )}
          <p id={ids.error} role="alert" className="text-small text-destructive empty:hidden">
            {error ? t(ERROR_TEXT[error]) : ''}
          </p>
        </DialogBody>
        <DialogFooter>
          {step === 'email' ? (
            <>
              <Button type="button" onClick={onDone}>
                {t('login_cancel')}
              </Button>
              <Button type="submit" disabled={busy} aria-disabled={busy || undefined}>
                {t('login_send_pwd')}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" onClick={otherEmail}>
                {t('app_login_other_email')}
              </Button>
              <Button type="button" disabled={busy} onClick={() => void sendCode()}>
                {t('app_login_resend')}
              </Button>
              <Button type="submit" disabled={busy || code.length !== 6}>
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
  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{t('login_user_status')}</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <DialogDescription>{t('app_login_signed_in_as', { email })}</DialogDescription>
      </DialogBody>
      <DialogFooter>
        <Button type="button" onClick={onDone}>
          {t('login_cancel')}
        </Button>
        <Button
          type="button"
          onClick={() => {
            void session.signOut();
            onDone();
          }}
        >
          {t('login_out')}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
