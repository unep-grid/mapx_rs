// SPDX-License-Identifier: GPL-3.0-or-later
// A view in the list (docs/views.md, "View card"; boards 03, 04; legacy
// view item). Closed: ring toggle, title, badges. On the map, open below
// the header, in legacy order: legend (a class click filters the map),
// description, action bar, and the settings section its settings button
// shows. Everything is in the card: no menu, no floating panel.
//
// The header button is the toggle (aria-pressed), named by the title and
// type, described by the badges; it is the list's roving tab stop. The open
// content follows it: Tab reaches the legend, the actions and the settings.
import { useContext, useId, useRef, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { RampLegend } from '@/components/ramp-legend';
import { type ViewBadge, ViewBadges } from '@/components/view-badge';
import {
  RingToggle,
  type LegendEntry,
  ViewActionBar,
  ViewDescription,
  ViewSection,
} from '@/components/view-item';
import { SessionContext } from '@/auth/session';
import { useI18n } from '@/i18n/context';
import { useOverflows } from '@/lib/overflow';
import { cardClass, cardPadding } from '@/lib/surface';
import { htmlToText } from '@/lib/html-text';
import { cn } from '@/lib/utils';

import { resolveText } from './model';
import type { ToolsState } from './useViewTools';
import { ViewSettingsSection } from './ViewSettings';
import { actionsOf } from './view-actions';
import type { ViewItem } from './types';

export interface ViewCardProps {
  view: ViewItem;
  title: string;
  titleLang?: string;
  on: boolean;
  /** The project open in the panel (shared views come from another). */
  project: string | null;
  badges: readonly ViewBadge[];
  badgeLabels: Readonly<Record<ViewBadge, string>>;
  /** Vector legend, with the classes left out by the legend filter. */
  legend: readonly LegendEntry[] | null;
  /** Title of the legend (legacy `titleLegend`); empty: the default title. */
  legendTitle?: string;
  onLegendClass: (index: number) => void;
  /** Raster legend image, or null (none, or it failed). */
  rasterLegend: { src: string; title: string } | null;
  onRasterLegendFail: () => void;
  /** Colour ramp of a hosted raster (`vr`), its ends formatted; null: none. */
  rampLegend?: { gradient: string; low: string; high: string; note?: string } | null;
  settingsOpen: boolean;
  onSettings: () => void;
  /** Opens the editor window of the view (its editors, in its own project). */
  onEdit?: () => void;
  /** Opens the code window of a custom code view (developers). */
  onEditCode?: () => void;
  /** Opens the style window of a vector or raster view (editors, in its own project). */
  onEditStyle?: () => void;
  /** Asks to delete the view (its editors, in its own project). */
  onDelete?: () => void;
  onToggle: () => void;
  onReset: () => void;
  onTable: () => void;
  /** Opens the metadata window of the view. */
  onMetadata: () => void;
  /** A temporary view: takes it out of the list (legacy unlink). */
  onRemoveTemporary?: () => void;
  /** A local view: removes it from this browser. */
  onRemoveLocal?: () => void;
  /** A local view: opens the upload manager on it (publishers). */
  onUploadLocal?: () => void;
  tools: ToolsState;
  /** The toggle as the list's roving tab stop (tabIndex, focus, keys). */
  toggleProps: React.ComponentProps<'button'> & { 'data-nav': string };
}

export function ViewCard(p: ViewCardProps) {
  const { t, language } = useI18n();
  const { view, on } = p;
  const id = useId();
  const titleId = `${id}-title`;
  const typeId = `${id}-type`;
  const badgesId = `${id}-badges`;
  const settingsId = `${id}-settings`;
  const issues = view.metadataCheck && !view.metadataCheck.valid;
  const abstract = view.abstract ? resolveText(view.abstract, language) : null;
  const toggleRef = useRef<HTMLButtonElement>(null);
  const session = useContext(SessionContext);
  const signedIn = useSyncExternalStore(
    session?.subscribe ?? noSubscribe,
    () => session?.getSnapshot().status === 'signed_in',
  );
  const developer = useSyncExternalStore(session?.subscribe ?? noSubscribe, () => {
    const s = session?.getSnapshot();
    return s?.status === 'signed_in' && s.user.isDeveloper === true;
  });
  return (
    <article
      data-slot="view-item"
      data-view-id={view.id}
      data-state={on ? 'on' : 'off'}
      aria-labelledby={titleId}
      className={cn('group/view flex w-full flex-col', cardClass, cardPadding)}>
      {/* The header keeps its height open or closed: opening only adds below. */}
      <div className="flex min-h-[50px] items-center gap-3 px-2.5">
        <button
          type="button"
          aria-pressed={on}
          aria-labelledby={`${titleId} ${typeId}`}
          aria-describedby={badgesId}
          ref={toggleRef}
          onClick={p.onToggle}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 self-stretch rounded-sm text-start outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          {...p.toggleProps}>
          <RingToggle kind={view.type} on={on} />
          <span
            id={titleId}
            data-slot="view-title"
            lang={p.titleLang}
            dir="auto"
            className="min-w-0 flex-1 text-body break-words">
            {p.title}
          </span>
          <span id={typeId} className="sr-only">
            {t(view.type)}
          </span>
        </button>
        <ViewBadges
          badges={p.badges}
          labels={p.badgeLabels}
          id={badgesId}
          onBadge={{
            metadata: p.onMetadata,
            ...(issues ? { issue: () => p.tools.showIssues(view) } : {}),
          }}
        />
      </div>
      {on && (
        <div className="flex flex-col gap-2.5 px-2.5 pt-1">
          {p.legend && (
            <LegendFilter entries={p.legend} title={p.legendTitle} onClass={p.onLegendClass} />
          )}
          {p.rasterLegend && (
            <ViewSection label={t('fold_view_legend')}>
              <button
                type="button"
                title={t('app_view_legend_full')}
                onClick={() => p.tools.showLegend(view)}
                className="flex flex-col items-start gap-1 rounded-sm pt-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                {p.rasterLegend.title && (
                  <span className="truncate text-small text-muted-foreground">
                    {p.rasterLegend.title}
                  </span>
                )}
                <img
                  src={p.rasterLegend.src}
                  alt={
                    p.rasterLegend.title
                      ? `${t('fold_view_legend')}: ${p.rasterLegend.title}`
                      : t('fold_view_legend')
                  }
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  data-slot="view-legend-image"
                  className="max-h-[120px] max-w-full object-contain object-left"
                  onError={(e) => {
                    // The legend goes: focus inside it moves to the toggle first.
                    if (e.currentTarget.parentElement?.contains(document.activeElement))
                      toggleRef.current?.focus();
                    p.onRasterLegendFail();
                  }}
                />
              </button>
            </ViewSection>
          )}
          {p.rampLegend && (
            <ViewSection label={t('fold_view_legend')}>
              <RampLegend label={t('fold_view_legend')} {...p.rampLegend} />
            </ViewSection>
          )}
          {abstract?.text && (
            <ViewDescription lang={abstract.lang ?? undefined}>
              {htmlToText(abstract.text)}
            </ViewDescription>
          )}
          <ViewActionBar
            label={t('app_view_tools', { title: p.title })}
            actions={actionsOf(p, settingsId, t, signedIn, developer)}
          />
          {p.settingsOpen && <ViewSettingsSection view={view} id={settingsId} />}
        </div>
      )}
    </article>
  );
}

/**
 * The vector legend as filters: a class click shows only the classes
 * pressed (legacy legend checkboxes); none pressed shows all. About six
 * rows show, the rest scroll (legacy).
 */
function LegendFilter({
  entries,
  title,
  onClass,
}: {
  entries: readonly LegendEntry[];
  title?: string;
  onClass: (index: number) => void;
}) {
  const { t } = useI18n();
  const [ref, overflows] = useOverflows<HTMLUListElement>();
  const any = entries.some((e) => e.off);
  return (
    <ViewSection label={title || t('fold_view_legend')}>
      <ul
        ref={ref}
        data-slot="view-legend"
        className={cn('flex max-h-[162px] flex-col overflow-y-auto', overflows && 'pe-1')}>
        {entries.map((e, i) => (
          <li key={`${i}-${e.label}`}>
            <button
              type="button"
              // Pressed: shown by the legend filter (only when some class is left out).
              aria-pressed={any ? !e.off : false}
              data-off={e.off || undefined}
              onClick={() => onClass(i)}
              className={cn(
                'flex h-[27px] w-full items-center gap-3 rounded-sm px-1 text-start text-body hover:bg-surface-contrast',
                'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                e.off && 'opacity-40',
              )}>
              <span
                aria-hidden="true"
                className="flex size-[23px] shrink-0 items-center justify-center forced-color-adjust-none">
                {e.shape === 'line' ? (
                  <span
                    className="h-[3px] w-full rounded-full"
                    style={{ backgroundColor: e.swatch }}
                  />
                ) : (
                  <span
                    data-slot="legend-swatch"
                    className={cn(
                      'border',
                      e.shape === 'point' ? 'size-3.5 rounded-full' : 'size-[21px]',
                    )}
                    style={{ backgroundColor: e.swatch, borderColor: e.outline ?? 'transparent' }}
                  />
                )}
              </span>
              <span dir="auto" className="min-w-0 truncate">
                {e.label}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </ViewSection>
  );
}

const noSubscribe = () => () => {};
