// SPDX-License-Identifier: GPL-3.0-or-later
// The login entry of the side panel (boards 05, 08): "Login" when signed
// out, the user email and the role in the open project when signed in
// (board 08: "email – Administrator"); both open the login dialog.
import { useState, useSyncExternalStore } from 'react';

import { panelIcons } from '@/components/icons';
import { useI18n } from '@/i18n/context';
import { cn } from '@/lib/utils';
import { ROLE_LABEL } from '@/projects/roles';
import { useOptionalProjects } from '@/projects/store';

import { LoginDialog } from './LoginDialog';
import { useSession } from './session';

export function LoginButton({ className }: { className?: string }) {
  const { t } = useI18n();
  const session = useSession();
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [open, setOpen] = useState(false);
  const Icon = panelIcons.login;
  const email = state.status === 'signed_in' ? state.user.email : null;
  const { current } = useOptionalProjects();
  const role = email && current ? t(ROLE_LABEL[current.role]) : null;
  return (
    <LoginDialog open={open} onOpenChange={setOpen}>
      <button
        type="button"
        className={cn(className, 'min-w-0 max-w-full')}
        aria-busy={state.status === 'unknown' || undefined}
        aria-label={
          email ? `${t('login_user_status')}: ${email}${role ? `, ${role}` : ''}` : undefined
        }>
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        <span className="truncate" dir={email ? 'ltr' : undefined}>
          {email ?? t('login_label')}
        </span>
        {role && <span className="shrink-0 text-muted-foreground">– {role}</span>}
      </button>
    </LoginDialog>
  );
}
