// SPDX-License-Identifier: GPL-3.0-or-later
import { useSyncExternalStore } from 'react';

import { useI18n } from '@/i18n/context';
import { dismissToast, getToasts, subscribeToasts } from '@/lib/toast';

import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from './ui/toast';

/** Renders the toasts queued with `toast()` (lib/toast.ts). Mount once. */
export function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  const { t } = useI18n();
  return (
    <ToastProvider>
      {items.map(({ id, title, description, variant, action, duration, open }) => (
        <Toast
          key={id}
          variant={variant}
          duration={duration}
          open={open}
          onOpenChange={(next) => {
            if (!next) dismissToast(id);
          }}>
          <div className="grid gap-1">
            <ToastTitle>{title}</ToastTitle>
            {description && (
              <ToastDescription className="whitespace-pre-line">{description}</ToastDescription>
            )}
          </div>
          {action && (
            <ToastAction altText={action.altText} onClick={action.onClick}>
              {action.label}
            </ToastAction>
          )}
          <ToastClose label={t('btn_close')} />
        </Toast>
      ))}
      <ToastViewport label={t('app_notifications')} />
    </ToastProvider>
  );
}
