// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * List button (Toolbox, board 04): a full-width row with its label at the
 * start and its icon at the end, stacked in grouped lists.
 */
import { useId } from 'react';
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import type { LucideIcon } from './icons';

export interface ListButtonProps extends React.ComponentProps<'button'> {
  icon?: LucideIcon;
  /**
   * Why the tool is not available here ("Soon", "Admins"…): shown as a tag,
   * the button stays focusable (aria-disabled) and is described by it, so
   * everyone learns where the tool lives and who may use it.
   */
  reason?: string;
}

const listButtonClass = cn(
  'flex h-7 w-full items-center justify-between gap-2 rounded-sm border border-input bg-background px-2 text-start text-small text-foreground transition-colors',
  'hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
  'aria-[current=page]:border-ring aria-[current=page]:bg-accent',
  'aria-disabled:cursor-default aria-disabled:text-muted-foreground aria-disabled:hover:bg-background',
  focusRing,
);

export function ListButton({
  icon: Icon,
  className,
  children,
  type = 'button',
  reason,
  onClick,
  ...props
}: ListButtonProps) {
  const id = useId();
  return (
    <button
      type={type}
      data-slot="list-button"
      aria-disabled={reason ? true : undefined}
      // Named by what it shows, label then reason (WCAG 2.5.3, label in name).
      aria-labelledby={reason ? `${id}-label ${id}-reason` : undefined}
      // Unavailable: no action, not even a form submit or a parent's handler.
      onClick={
        reason
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
            }
          : onClick
      }
      className={cn(listButtonClass, className)}
      {...props}>
      <span id={`${id}-label`} className="min-w-0 flex-1 truncate">
        {children}
      </span>
      {/* A space: the label and the reason read as two words. */}
      {reason && ' '}
      {reason && (
        <span
          id={`${id}-reason`}
          data-slot="list-button-reason"
          className="shrink-0 rounded-full border border-border px-1.5 text-meta">
          {reason}
        </span>
      )}
      {Icon && <Icon aria-hidden="true" className="size-3.5 shrink-0" />}
    </button>
  );
}

export interface ListLinkProps extends React.ComponentProps<'a'> {
  icon?: LucideIcon;
}

/**
 * A list row that navigates (`href`): the list button's look, a link's
 * semantics. `aria-current="page"` marks the current item.
 */
export function ListLink({ icon: Icon, className, children, ...props }: ListLinkProps) {
  return (
    <a data-slot="list-link" className={cn(listButtonClass, 'no-underline', className)} {...props}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {Icon && <Icon aria-hidden="true" className="size-3.5 shrink-0" />}
    </a>
  );
}

/** A titled group of list buttons (Toolbox sections). */
export function ListGroup({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section aria-label={title} className={cn('flex flex-col gap-1', className)}>
      <h3 className="text-body text-foreground">{title}</h3>
      <div className="flex flex-col gap-1 rounded-sm border border-input bg-surface-faded p-1">
        {children}
      </div>
    </section>
  );
}
