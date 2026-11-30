// SPDX-License-Identifier: GPL-3.0-or-later
import { X } from 'lucide-react';

import { defineEntry } from '@/catalog/entry';
import { forced, sid, Specimen } from '@/catalog/parts';
import { cn } from '@/lib/utils';

import { toastActionClass, toastCloseClass, toastVariants } from '../ui/toast';

type State = 'default' | 'destructive' | 'with-action' | 'action-hover' | 'close-focus';

function ToastPreview({
  state,
  title,
  description,
  action,
}: {
  state: State;
  title: string;
  description?: string;
  action?: boolean;
}) {
  const variant = state === 'destructive' ? 'destructive' : 'default';
  return (
    <div
      data-variant={variant}
      className={cn(toastVariants({ variant }), 'w-80')}
      {...sid(`toast/${state}`)}>
      <div className="grid gap-1">
        <p className="text-small">{title}</p>
        {description && <p className="text-small">{description}</p>}
      </div>
      {action && (
        <span
          className={toastActionClass}
          {...forced(state === 'action-hover' ? 'hover' : undefined)}>
          Undo
        </span>
      )}
      <span
        className={toastCloseClass}
        {...forced(state === 'close-focus' ? 'focus-visible' : undefined)}>
        <X className="size-4" />
      </span>
    </div>
  );
}

export default defineEntry({
  id: 'toast-parts',
  name: 'Toast parts',
  group: 'Feedback',
  status: 'stable',
  file: 'components/ui/toast.tsx',
  purpose: 'The parts the Toaster draws toasts with; features call toast(), never these.',
  use: ['Only inside components/toaster.tsx.'],
  dontUse: ['Showing a message from a feature: call toast() (see Toast).'],
  a11y: ['Radix Toast: viewport region, F8 moves focus to it, swipe to dismiss.'],
  tokens: ['popover', 'destructive', 'border'],
  decision: {
    choice: 'Parts are internal to the Toaster.',
    why: 'One queue and one look for every message.',
  },
  exports: [
    'ToastProvider',
    'ToastViewport',
    'toastVariants',
    'ToastProps',
    'Toast',
    'toastActionClass',
    'ToastAction',
    'toastCloseClass',
    'ToastClose',
    'ToastTitle',
    'ToastDescription',
  ],
  examples: [
    {
      id: 'static',
      title: 'Shown (static): default, destructive, with action, action hover, close focus',
      render: () => (
        // #region static
        <Specimen className="flex-col">
          <ToastPreview state="default" title="View saved" description="Forest cover, 2020" />
          <ToastPreview
            state="destructive"
            title="Upload failed"
            description="The file is too large."
          />
          <ToastPreview state="with-action" title="Layer removed" action />
          <ToastPreview state="action-hover" title="Layer removed" action />
          <ToastPreview state="close-focus" title="View saved" description="Forest cover, 2020" />
        </Specimen>
        // #endregion
      ),
    },
  ],
});
