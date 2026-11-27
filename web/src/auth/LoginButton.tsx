// SPDX-License-Identifier: GPL-3.0-or-later
// The login entry of the side panel (boards 05, 08): "Login" when signed
// out, the user email when signed in; both open the login dialog.
import { useState, useSyncExternalStore } from 'react';

import { panelIcons } from '@/components/icons';
import { useI18n } from '@/i18n/context';
import { cn } from '@/lib/utils';

import { LoginDialog } from './LoginDialog';
import { useSession } from './session';

export function LoginButton({ className }: { className?: string }) {
  const { t } = useI18n();
  const session = useSession();
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [open, setOpen] = useState(false);
  const Icon = panelIcons.login;
  const email = state.status === 'signed_in' ? state.user.email : null;
  return (
    <>
      <button
        type="button"
        className={cn(className, 'min-w-0 max-w-full')}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-busy={state.status === 'unknown' || undefined}
        aria-label={email ? `${t('login_user_status')}: ${email}` : undefined}
        data-testid="login-button"
      >
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        <span className="truncate" dir={email ? 'ltr' : undefined}>
          {email ?? t('login_label')}
        </span>
      </button>
      <LoginDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
