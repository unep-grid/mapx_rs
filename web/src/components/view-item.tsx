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
  metadata: 'text-link',
  issue: 'text-destructive',
  editable: 'text-success',
  restricted: 'text-view-cc',
  stats: 'text-view-sm',
};

/** The ring toggle: 30 px circle, 3 px border, 5 px when on (or hovered). */
export function RingToggle({ kind, on, className }: { kind: ViewKind; on: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-slot="ring-toggle"
      data-state={on ? 'on' : 'off'}
      className={cn(
        'block size-[30px] shrink-0 rounded-full transition-[border-width] duration-100',
        on ? cn('border-[5px]', RING[kind].on) : cn('border-[3px] group-hover/view:border-[5px]', RING[kind].off),
        className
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
  /** Pointer actions of some badges (the list gives keyboard users the same in a menu). */
  onBadge?: Partial<Record<ViewBadge, () => void>>;
}

export function ViewBadges({ badges, labels, id, onBadge }: ViewBadgesProps) {
  if (badges.length === 0) return null;
  return (
    <span
      id={id}
      data-slot="view-badges"
      className="flex shrink-0 items-center gap-1 opacity-40 saturate-50 transition-[opacity,filter] group-hover/view:opacity-100 group-hover/view:saturate-100"
    >
      {badges.map((b) => {
        const Icon: LucideIcon = badgeIcons[b];
        return (
          <span
            key={b}
            title={labels[b]}
            data-badge={b}
            className={cn('inline-flex', BADGE_COLOR[b], onBadge?.[b] && 'cursor-pointer')}
            onClick={
              onBadge?.[b]
                ? (e) => {
                    e.stopPropagation();
                    onBadge[b]?.();
                  }
                : undefined
            }
          >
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

export function ViewItem({ title, kind, on, badges = [], badgeLabels, badgesId, onBadge, titleId, titleLang, titleClassName, actions, children, className, ...props }: ViewItemProps) {
  return (
    <div
      data-slot="view-item"
      data-state={on ? 'on' : 'off'}
      className={cn('group/view flex min-h-[60px] w-full flex-col', cardClass, cardPadding, className)}
      {...props}
    >
      <div className="flex min-h-[50px] items-center gap-3 px-2.5">
        <RingToggle kind={kind} on={on} />
        <span id={titleId} data-slot="view-title" lang={titleLang} dir="auto" className={cn('min-w-0 flex-1 text-body break-words', titleClassName)}>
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
      <span className="border-b border-border pb-0.5 text-small text-muted-foreground">{label}</span>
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
    <ul ref={ref} aria-label={label} tabIndex={overflows ? 0 : undefined} className="flex max-h-[156px] flex-col overflow-y-auto border-b border-border focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
      {rules.map((rule) => (
        <li key={rule.label} className="flex min-h-[27px] items-center gap-3 rounded-sm px-1 text-body hover:bg-surface-contrast">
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
      className="max-h-[220px] overflow-y-auto border-y border-border p-2.5 text-body break-words focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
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
}

/** The action bar at the foot of an open view item (board 03). */
export function ViewActionBar({ label, actions }: { label: string; actions: readonly ViewAction[] }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-2 pt-5 pb-2.5">
      {actions.map(({ id, label: name, icon: Icon, onSelect, disabled }) => (
        <button
          key={id}
          type="button"
          title={name}
          aria-label={name}
          disabled={disabled}
          onClick={onSelect}
          // MapX view controls (mx_base.css): faded until pointed at.
          className="inline-flex size-[25px] items-center justify-center rounded-sm text-foreground opacity-50 transition-opacity hover:opacity-100 focus-visible:opacity-100 disabled:opacity-25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Icon aria-hidden="true" className="size-4" />
        </button>
      ))}
    </div>
  );
}

export interface LegendEntry {
  label: string;
  /** Colours of the rule (map data, not UI): its fill with opacity, its outline when drawn. */
  swatch: string;
  outline: string | null;
  shape: 'point' | 'line' | 'polygon';
  /** Left out by the legend filter of the view: dimmed. */
  off?: boolean;
}

/**
 * The legend of a view inside its list row: every class, not focusable (the
 * row is the control; it names the legend as its description).
 */
export function ViewLegendRows({ id, entries }: { id: string; entries: readonly LegendEntry[] }) {
  const shown = entries;
  return (
    <ul id={id} aria-hidden="true" data-slot="view-legend" className="flex flex-col">
      {shown.map((e, i) => (
        <li key={`${i}-${e.label}`} data-off={e.off || undefined} className={cn('flex h-[27px] items-center gap-3 px-1 text-body', e.off && 'opacity-40')}>
          <span aria-hidden="true" className="flex size-[23px] shrink-0 items-center justify-center forced-color-adjust-none">
            {e.shape === 'line' ? (
              <span className="h-[3px] w-full rounded-full" style={{ backgroundColor: e.swatch }} />
            ) : (
              <span
                data-slot="legend-swatch"
                className={cn('border', e.shape === 'point' ? 'size-3.5 rounded-full' : 'size-[21px]')}
                style={{ backgroundColor: e.swatch, borderColor: e.outline ?? 'transparent' }}
              />
            )}
          </span>
          <span dir="auto" className="min-w-0 truncate">
            {e.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The legend image of a raster view inside its list row (an image served by
 * the view's source), at most `height` pixels tall; when it fails, `onFail`.
 */
export function ViewLegendImage({
  id,
  src,
  alt,
  title,
  height,
  onFail,
}: {
  id: string;
  src: string;
  alt: string;
  title?: string;
  height: number;
  /** The image did not load: the list drops the legend. */
  onFail?: () => void;
}) {
  return (
    <figure id={id} aria-hidden="true" data-slot="view-legend-image" className="flex flex-col gap-1">
      {/* One line and a fixed box: the list reserves the height of the row. */}
      {title && <figcaption className="truncate text-small text-muted-foreground">{title}</figcaption>}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="max-w-full object-contain object-left"
        style={{ height }}
        onError={(e) => {
          e.currentTarget.hidden = true;
          onFail?.();
        }}
      />
    </figure>
  );
}
