// SPDX-License-Identifier: GPL-3.0-or-later
// "Invite a new member" (docs/projects.md, "Invitations"): an address and
// an optional message; the API mails the link. Admins only.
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
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { fieldClass } from '@/lib/form';
import { cn } from '@/lib/utils';

import { createInvitationsApi, inviteErrorKey, type InvitationsApi } from './invitations';

export interface InviteDialogProps {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api?: InvitationsApi;
}

export function InviteDialog({ projectId, open, onOpenChange, api: given }: InviteDialogProps) {
  const { t } = useI18n();
  const [api] = useState(() => given ?? createInvitationsApi());
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const ids = { email: useId(), message: useId(), hint: useId(), form: useId() };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const address = email.trim();
    if (!address || busy) return;
    setBusy(true);
    setStatus(null);
    const r = await api.invite(projectId, address, message);
    setBusy(false);
    if (r.ok) {
      setStatus({ ok: true, text: t('app_invite_sent', { email: address }) });
      setEmail('');
    } else setStatus({ ok: false, text: t(inviteErrorKey(r.error) as MessageKey) });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setStatus(null);
        onOpenChange(o);
      }}>
      <DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{t('project_invite_modal_title')}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <form id={ids.form} className="flex flex-col gap-3" onSubmit={(e) => void send(e)}>
            <div className="flex flex-col gap-1">
              <label htmlFor={ids.email} className="text-small text-muted-foreground">
                {t('email')}
              </label>
              <Input
                id={ids.email}
                type="email"
                autoComplete="off"
                value={email}
                disabled={busy}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={ids.message} className="text-small text-muted-foreground">
                {t('app_invite_message_label')}
              </label>
              <textarea
                id={ids.message}
                rows={6}
                className={cn(fieldClass, 'py-1.5')}
                value={message}
                disabled={busy}
                aria-describedby={ids.hint}
                onChange={(e) => setMessage(e.target.value)}
              />
              <p id={ids.hint} className="text-meta text-muted-foreground">
                {t('app_invite_message_hint', { tag: '{{link}}' })}
              </p>
            </div>
          </form>
        </DialogBody>
        <DialogFooter>
          <div className="flex shrink-0 gap-2">
            <DialogClose asChild>
              <Button type="button">{t('btn_close')}</Button>
            </DialogClose>
            <Button
              type="submit"
              form={ids.form}
              variant="primary"
              disabled={busy || !email.trim()}>
              {t('btn_invite')}
            </Button>
          </div>
          <p
            role="status"
            className={cn(
              'ms-auto min-w-0 text-small',
              status && !status.ok && 'text-destructive',
            )}>
            {status?.text ?? ''}
          </p>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
