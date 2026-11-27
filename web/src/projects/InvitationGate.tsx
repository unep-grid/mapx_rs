// SPDX-License-Identifier: GPL-3.0-or-later
// Opens an invitation link (docs/projects.md, "Invitations"; D-17): the app
// loaded with `?invitation=<token>` shows the project and the invited
// address. Signed out, it asks for a sign-in with that address (the login
// dialog starts with it); signed in as that address, it accepts and opens
// the project; signed in as another, it says so. The token leaves the URL
// once used or dismissed.
import { useEffect, useState, useSyncExternalStore } from 'react';

import { LoginDialog } from '@/auth/LoginDialog';
import { useSession } from '@/auth/session';
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '@/i18n/context';
import { roundButtonClass } from '@/lib/form';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { resolveText } from '@/views/model';

import { createInvitationsApi, type InvitationPreview, invitationOf, type InvitationsApi, withoutInvitation } from './invitations';
import { useProjectStore } from './store';

export interface InvitationGateProps {
  api?: InvitationsApi;
  /** The page URL and how to rewrite it (tests). */
  href?: () => string;
  replace?: (href: string) => void;
}

type Loaded = { kind: 'loading' } | { kind: 'missing' } | { kind: 'failed' } | { kind: 'found'; preview: InvitationPreview };

export function InvitationGate({
  api: given,
  href = () => window.location.href,
  replace = (next) => window.history.replaceState(window.history.state, '', next),
}: InvitationGateProps) {
  const { t, language } = useI18n();
  const session = useSession();
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const store = useProjectStore();
  const [api] = useState(() => given ?? createInvitationsApi());
  const [token, setToken] = useState(() => invitationOf(href()));
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [open, setOpen] = useState(true);
  const [loginOpen, setLoginOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let current = true;
    void api.preview(token).then((r) => {
      if (!current) return;
      if (!r.ok) setLoaded({ kind: 'failed' });
      else setLoaded(r.value ? { kind: 'found', preview: r.value } : { kind: 'missing' });
    });
    return () => {
      current = false;
    };
  }, [api, token]);

  if (!token) return null;

  const done = () => {
    replace(withoutInvitation(href()));
    setToken(null);
  };

  const preview = loaded.kind === 'found' ? loaded.preview : null;
  const project = preview ? resolveText(preview.projectTitle, language).text || preview.projectId : '';
  const me = state.status === 'signed_in' ? state.user.email : null;
  const mine = Boolean(preview && me && me.toLowerCase() === preview.email.toLowerCase());

  const accept = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    const r = await api.accept(token);
    setBusy(false);
    if (!r.ok) {
      setError(r.error === 'expired' ? t('app_invite_expired') : r.error === 'used' ? t('app_invite_used') : t('app_invite_failed'));
      return;
    }
    done();
    await store.switchTo(r.value.projectId);
    toast({ title: t('app_invite_joined', { project }) });
  };

  let text: string;
  if (loaded.kind === 'loading') text = t('search_results_loading');
  else if (loaded.kind === 'failed') text = t('app_invite_failed');
  else if (!preview) text = t('app_invite_invalid');
  else if (preview.state === 'expired') text = t('app_invite_expired');
  else if (preview.state === 'accepted') text = t('app_invite_used');
  else if (!me) text = `${t('app_invite_text', { project, email: preview.email })} ${t('app_invite_login')}`;
  else if (!mine) text = t('app_invite_wrong', { email: preview.email, me });
  else text = t('app_invite_text', { project, email: preview.email });
  const canAccept = preview?.state === 'open' && mine;
  const canLogIn = preview?.state === 'open' && !me;

  return (
    <>
      <Dialog
        open={open && !loginOpen}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) done();
        }}
      >
        <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
          <DialogHeader className="text-start">
            <DialogTitle className="text-title">{t('app_invite_title')}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <p className="text-body">{text}</p>
            {error && (
              <p role="alert" className="text-small text-destructive">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter className="justify-end gap-2">
            <DialogClose className={roundButtonClass}>{t('btn_close')}</DialogClose>
            {canLogIn && (
              <button type="button" className={cn(roundButtonClass, 'border-ring')} onClick={() => setLoginOpen(true)}>
                {t('login_label')}
              </button>
            )}
            {canAccept && (
              <button type="button" className={cn(roundButtonClass, 'border-ring')} disabled={busy} onClick={() => void accept()}>
                {t('project_invite_message_accept', { project })}
              </button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Back to the invitation once the login dialog closes, signed in or not. */}
      <LoginDialog open={loginOpen} onOpenChange={setLoginOpen} email={preview?.email} />
    </>
  );
}
