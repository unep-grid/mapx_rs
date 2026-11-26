// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * List button (Toolbox, board 04): a full-width row with its label at the
 * start and its icon at the end, stacked in grouped lists.
 */
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import type { LucideIcon } from './icons';

export interface ListButtonProps extends React.ComponentProps<'button'> {
  icon?: LucideIcon;
}

const listButtonClass = cn(
  'flex h-7 w-full items-center justify-between gap-2 rounded-sm border border-input bg-background px-2 text-start text-small text-foreground transition-colors',
  'hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
  focusRing,
);

export function ListButton({ icon: Icon, className, children, type = 'button', ...props }: ListButtonProps) {
  return (
    <button type={type} data-slot="list-button" className={cn(listButtonClass, className)} {...props}>
      <span className="min-w-0 truncate">{children}</span>
      {Icon && <Icon aria-hidden="true" className="size-3.5 shrink-0" />}
    </button>
  );
}

/** A titled group of list buttons (Toolbox sections). */
export function ListGroup({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn('flex flex-col gap-1', className)}>
      <h3 className="text-body text-foreground">{title}</h3>
      <div className="flex flex-col gap-1 rounded-sm border border-input bg-surface-faded p-1">{children}</div>
    </section>
  );
}
