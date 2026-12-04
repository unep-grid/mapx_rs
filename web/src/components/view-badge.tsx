// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * View badges (standalone entities): the status icons describing a view
 * (public, shared, temporary, local, metadata, issue, editable, restricted,
 * stats). Muted at rest when shown in a row (`ViewBadges`) so they do not
 * compete with titles, and coloured on hover or focus. A badge with an action
 * (such as metadata issues) renders as a button.
 */
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { badgeIcons, type LucideIcon } from './icons';

export type ViewBadge = keyof typeof badgeIcons;

export const VIEW_BADGE_COLOR: Record<ViewBadge, string> = {
  public: 'text-success',
  shared: 'text-view-rt',
  temporary: 'text-warning',
  local: 'text-view-gj',
  metadata: 'text-primary',
  issue: 'text-destructive',
  editable: 'text-success',
  restricted: 'text-view-cc',
  stats: 'text-view-sm',
};

export interface ViewBadgeIconProps {
  badge: ViewBadge;
  /** Accessible name (translated), also shown as tooltip title. */
  label: string;
  /** Optional click handler: when provided, renders as a button. */
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

/** One standalone view badge icon (static span, or button when actionable). */
export function ViewBadgeIcon({ badge, label, onClick, className }: ViewBadgeIconProps) {
  const Icon: LucideIcon = badgeIcons[badge];
  if (onClick) {
    return (
      <button
        type="button"
        title={label}
        data-slot="view-badge"
        data-badge={badge}
        className={cn(
          '-m-[5px] inline-flex size-6 cursor-pointer items-center justify-center rounded-sm',
          VIEW_BADGE_COLOR[badge],
          focusRing,
          className,
        )}
        onClick={(e) => {
          e.stopPropagation();
          onClick(e);
        }}>
        <Icon aria-hidden="true" className="size-3.5" />
        <span className="sr-only">{label}</span>
      </button>
    );
  }
  return (
    <span
      title={label}
      data-slot="view-badge"
      data-badge={badge}
      className={cn('inline-flex', VIEW_BADGE_COLOR[badge], className)}>
      <Icon aria-hidden="true" className="size-3.5" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export interface ViewBadgesProps {
  badges: readonly ViewBadge[];
  /** Translated label per badge, read by screen readers. */
  labels: Readonly<Record<ViewBadge, string>>;
  /** Id of the row, for a list describing its item with it. */
  id?: string;
  /** Actions of some badges: those badges render as buttons. */
  onBadge?: Partial<Record<ViewBadge, () => void>>;
  /** When false, renders at full colour instead of muted-until-hover. */
  muted?: boolean;
  className?: string;
}

/** A row of view badges, muted at rest and full colour on hover/focus. */
export function ViewBadges({
  badges,
  labels,
  id,
  onBadge,
  muted = true,
  className,
}: ViewBadgesProps) {
  if (badges.length === 0) return null;
  return (
    <span
      id={id}
      data-slot="view-badges"
      className={cn(
        'flex shrink-0 items-center gap-1',
        muted &&
          'opacity-40 saturate-50 transition-[opacity,filter] group-hover/view:opacity-100 group-hover/view:saturate-100 focus-within:opacity-100 focus-within:saturate-100',
        className,
      )}>
      {badges.map((b) => {
        const action = onBadge?.[b];
        return (
          <ViewBadgeIcon
            key={b}
            badge={b}
            label={labels[b]}
            onClick={action ? () => action() : undefined}
          />
        );
      })}
    </span>
  );
}
