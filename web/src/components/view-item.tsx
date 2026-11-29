// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * View item (boards 03, 04): a card in the views list. Closed: ring toggle,
 * title, badge row. Open: below the header, its legend, description and
 * action bar (children). The ring's colour is the view type, its weight the
 * on / off state; badges are muted until the item is hovered.
 *
 * The item is presentational: the list owning it decides its semantics (a
 * tree item in the views panel); the ring is drawn, not a control.
 */
import { useId } from 'react';
import type * as React from 'react';

import { cardClass, cardPadding } from '@/lib/surface';
import { useOverflows } from '@/lib/overflow';
import { cn } from '@/lib/utils';

import { badgeIcons, type LucideIcon } from './icons';

export type ViewKind = 'vt' | 'rt' | 'gj' | 'sm' | 'cc';
export type ViewBadge = keyof typeof badgeIcons;

const RING: Record<ViewKind, { off: string; on: string }> = {
  vt: { off: 'border-view-vt', on: 'border-view-vt-on' },
  rt: { off: 'border-view-rt', on: 'border-view-rt-on' },
  gj: { off: 'border-view-gj', on: 'border-view-gj-on' },
  sm: { off: 'border-view-sm', on: 'border-view-sm-on' },
  cc: { off: 'border-view-cc', on: 'border-view-cc-on' },
};

const BADGE_COLOR: Record<ViewBadge, string> = {
  public: 'text-success',
  shared: 'text-view-rt',
  temporary: 'text-warning',
  local: 'text-view-gj',
  metadata: 'text-link',
  issue: 'text-destructive',
  editable: 'text-success',
  restricted: 'text-view-cc',
  stats: 'text-view-sm',
};

/** The ring toggle: 30 px circle, 3 px border, 5 px when on (or hovered). */
export function RingToggle({
  kind,
  on,
  className,
}: {
  kind: ViewKind;
  on: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-slot="ring-toggle"
      data-state={on ? 'on' : 'off'}
      className={cn(
        'block size-[30px] shrink-0 rounded-full transition-[border-width] duration-100',
        on
          ? cn('border-[5px]', RING[kind].on)
          : cn('border-[3px] group-hover/view:border-[5px]', RING[kind].off),
        className,
      )}
    />
  );
}

export interface ViewBadgesProps {
  badges: readonly ViewBadge[];
  /** Translated label per badge, read by screen readers. */
  labels: Readonly<Record<ViewBadge, string>>;
  /** Id of the row, for a list describing its item with it. */
  id?: string;
  /** Actions of some badges: those badges are buttons. */
  onBadge?: Partial<Record<ViewBadge, () => void>>;
}

export function ViewBadges({ badges, labels, id, onBadge }: ViewBadgesProps) {
  if (badges.length === 0) return null;
  return (
    <span
      id={id}
      data-slot="view-badges"
      className="flex shrink-0 items-center gap-1 opacity-40 saturate-50 transition-[opacity,filter] group-hover/view:opacity-100 group-hover/view:saturate-100">
      {badges.map((b) => {
        const Icon: LucideIcon = badgeIcons[b];
        return onBadge?.[b] ? (
          // A badge with an action (the metadata issues) is a button, as legacy.
          <button
            key={b}
            type="button"
            title={labels[b]}
            data-badge={b}
            className={cn(
              '-m-[5px] inline-flex size-6 cursor-pointer items-center justify-center rounded-sm',
              BADGE_COLOR[b],
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            )}
            onClick={(e) => {
              e.stopPropagation();
              onBadge[b]?.();
            }}>
            <Icon aria-hidden="true" className="size-3.5" />
            <span className="sr-only">{labels[b]}</span>
          </button>
        ) : (
          <span
            key={b}
            title={labels[b]}
            data-badge={b}
            className={cn('inline-flex', BADGE_COLOR[b])}>
            <Icon aria-hidden="true" className="size-3.5" />
            <span className="sr-only">{labels[b]}</span>
          </span>
        );
      })}
    </span>
  );
}

export interface ViewItemProps extends Omit<React.ComponentProps<'div'>, 'title'> {
  title: React.ReactNode;
  kind: ViewKind;
  on: boolean;
  badges?: readonly ViewBadge[];
  badgeLabels: Readonly<Record<ViewBadge, string>>;
  /** Id of the badge row (a list describes its item with it). */
  badgesId?: string;
  /** Pointer actions of some badges. */
  onBadge?: Partial<Record<ViewBadge, () => void>>;
  /** Id of the title (a list names its item with it). */
  titleId?: string;
  /** Language of the title, when it differs from the interface. */
  titleLang?: string;
  /** Open content (legend, description, action bar); the item is closed without it. */
  children?: React.ReactNode;
  /** Extra classes for the title (a list may clamp it). */
  titleClassName?: string;
  /** Shortcuts at the end of the header (an active view in a list). */
  actions?: React.ReactNode;
}

export function ViewItem({
  title,
  kind,
  on,
  badges = [],
  badgeLabels,
  badgesId,
  onBadge,
  titleId,
  titleLang,
  titleClassName,
  actions,
  children,
  className,
  ...props
}: ViewItemProps) {
  return (
    <div
      data-slot="view-item"
      data-state={on ? 'on' : 'off'}
      className={cn(
        'group/view flex min-h-[60px] w-full flex-col',
        cardClass,
        cardPadding,
        className,
      )}
      {...props}>
      <div className="flex min-h-[50px] items-center gap-3 px-2.5">
        <RingToggle kind={kind} on={on} />
        <span
          id={titleId}
          data-slot="view-title"
          lang={titleLang}
          dir="auto"
          className={cn('min-w-0 flex-1 text-body break-words', titleClassName)}>
          {title}
        </span>
        <ViewBadges badges={badges} labels={badgeLabels} id={badgesId} onBadge={onBadge} />
        {actions}
      </div>
      {children && <div className="flex flex-col gap-5 px-2.5 pt-2.5">{children}</div>}
    </div>
  );
}

/** Labelled section inside an open view item (Legend, …): faded label over a rule. */
export function ViewSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <span className="border-b border-border pb-0.5 text-small text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  );
}

export interface LegendRule {
  label: string;
  /** Fill of the rule's swatch: a colour from the view style (data, not UI). */
  swatch: string;
}

/**
 * Vector legend: one row per rule, swatch then label; about six rows show, the
 * rest scroll (legacy mx_legends.css). Patterns and complex legends: M4.
 */
export function ViewLegend({ label, rules }: { label: string; rules: readonly LegendRule[] }) {
  const [ref, overflows] = useOverflows<HTMLUListElement>();
  return (
    <ul
      ref={ref}
      aria-label={label}
      tabIndex={overflows ? 0 : undefined}
      className="flex max-h-[156px] flex-col overflow-y-auto border-b border-border focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
      {rules.map((rule) => (
        <li
          key={rule.label}
          className="flex min-h-[27px] items-center gap-3 rounded-sm px-1 text-body hover:bg-surface-contrast">
          <span
            aria-hidden="true"
            data-slot="legend-swatch"
            className="size-[23px] shrink-0 border border-border forced-color-adjust-none"
            style={{ backgroundColor: rule.swatch }}
          />
          <span dir="auto" className="min-w-0 break-words">
            {rule.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The view's description, between two rules; long text scrolls. */
export function ViewDescription({ children, lang }: { children: React.ReactNode; lang?: string }) {
  const [ref, overflows] = useOverflows<HTMLParagraphElement>();
  return (
    <p
      ref={ref}
      lang={lang}
      dir="auto"
      tabIndex={overflows ? 0 : undefined}
      className="max-h-[220px] overflow-y-auto border-y border-border p-2.5 text-body break-words whitespace-pre-line focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
      {children}
    </p>
  );
}

export interface ViewAction {
  id: string;
  label: string;
  icon: LucideIcon;
  onSelect?: () => void;
  disabled?: boolean;
  /** A disclosure (the settings): its state and the section it shows. */
  expanded?: boolean;
  controls?: string;
  /** Shown on hover after the name (a disabled action: why). */
  hint?: string;
}

/** The action bar at the foot of an open view item (board 03). */
export function ViewActionBar({
  label,
  actions,
}: {
  label: string;
  actions: readonly ViewAction[];
}) {
  const hints = useId();
  const hintIds = new Map(
    [...new Set(actions.flatMap((a) => (a.hint ? [a.hint] : [])))].map((h, i) => [
      h,
      `${hints}-${i}`,
    ]),
  );
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-2 py-2.5">
      {actions.map(
        ({ id, label: name, icon: Icon, onSelect, disabled, expanded, controls, hint }) => (
          <button
            key={id}
            type="button"
            data-action={id}
            title={hint ? `${name} (${hint})` : name}
            aria-label={name}
            aria-expanded={expanded}
            aria-controls={controls}
            // Unavailable actions stay focusable and say why (aria-disabled, a described hint).
            aria-disabled={disabled || undefined}
            aria-describedby={hint ? hintIds.get(hint) : undefined}
            onClick={disabled ? undefined : onSelect}
            // MapX view controls (mx_base.css): faded until pointed at.
            className="inline-flex size-[25px] items-center justify-center rounded-sm text-foreground opacity-50 transition-opacity hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 aria-disabled:opacity-25 aria-disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <Icon aria-hidden="true" className="size-4" />
          </button>
        ),
      )}
      {[...hintIds].map(([hint, id]) => (
        <span key={id} id={id} hidden>
          {hint}
        </span>
      ))}
    </div>
  );
}

/** A class of a vector legend, as a view card shows it (ViewCard.tsx). */
export interface LegendEntry {
  label: string;
  /** Colours of the rule (map data, not UI): its fill with opacity, its outline when drawn. */
  swatch: string;
  outline: string | null;
  shape: 'point' | 'line' | 'polygon';
  /** Left out by the legend filter of the view: dimmed. */
  off?: boolean;
}
