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
import { useId } from 'react';
import type * as React from 'react';

import { viewActionIcons as I } from '@/components/icons';
import { RingToggle, type LegendEntry, type ViewAction, ViewActionBar, type ViewBadge, ViewBadges, ViewDescription, ViewSection } from '@/components/view-item';
import { useI18n } from '@/i18n/context';
import { useOverflows } from '@/lib/overflow';
import { cardClass, cardPadding } from '@/lib/surface';
import { cn } from '@/lib/utils';

import { resolveText } from './model';
import type { ToolsState } from './useViewTools';
import { ViewSettingsSection } from './ViewSettings';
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
  onLegendClass: (index: number) => void;
  /** Raster legend image, or null (none, or it failed). */
  rasterLegend: { src: string; title: string } | null;
  onRasterLegendFail: () => void;
  settingsOpen: boolean;
  onSettings: () => void;
  onToggle: () => void;
  onReset: () => void;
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
  return (
    <article
      data-slot="view-item"
      data-view-id={view.id}
      data-state={on ? 'on' : 'off'}
      aria-labelledby={titleId}
      className={cn('group/view flex w-full flex-col', cardClass, cardPadding)}
    >
      {/* The header keeps its height open or closed: opening only adds below. */}
      <div className="flex min-h-[50px] items-center gap-3 px-2.5">
        <button
          type="button"
          aria-pressed={on}
          aria-labelledby={`${titleId} ${typeId}`}
          aria-describedby={badgesId}
          onClick={p.onToggle}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 self-stretch rounded-sm text-start outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          {...p.toggleProps}
        >
          <RingToggle kind={view.type} on={on} />
          <span id={titleId} data-slot="view-title" lang={p.titleLang} dir="auto" className="min-w-0 flex-1 text-body break-words">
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
          onBadge={issues ? { issue: () => p.tools.showIssues(view) } : undefined}
        />
      </div>
      {on && (
        <div className="flex flex-col gap-2.5 px-2.5 pt-1">
          {p.legend && <LegendFilter entries={p.legend} onClass={p.onLegendClass} />}
          {p.rasterLegend && (
            <ViewSection label={t('fold_view_legend')}>
              <button
                type="button"
                title={t('app_view_legend_full')}
                onClick={() => p.tools.showLegend(view)}
                className="flex flex-col items-start gap-1 rounded-sm pt-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {p.rasterLegend.title && <span className="truncate text-small text-muted-foreground">{p.rasterLegend.title}</span>}
                <img
                  src={p.rasterLegend.src}
                  alt={p.rasterLegend.title ? `${t('fold_view_legend')}: ${p.rasterLegend.title}` : t('fold_view_legend')}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  data-slot="view-legend-image"
                  className="max-h-[120px] max-w-full object-contain object-left"
                  onError={p.onRasterLegendFail}
                />
              </button>
            </ViewSection>
          )}
          {abstract?.text && <ViewDescription lang={abstract.lang ?? undefined}>{abstract.text}</ViewDescription>}
          <ViewActionBar label={t('app_view_tools', { title: p.title })} actions={actionsOf(p, settingsId, t)} />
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
function LegendFilter({ entries, onClass }: { entries: readonly LegendEntry[]; onClass: (index: number) => void }) {
  const { t } = useI18n();
  const [ref, overflows] = useOverflows<HTMLUListElement>();
  const any = entries.some((e) => e.off);
  return (
    <ViewSection label={t('fold_view_legend')}>
      <ul ref={ref} data-slot="view-legend" className={cn('flex max-h-[162px] flex-col overflow-y-auto', overflows && 'pe-1')}>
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
              )}
            >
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
            </button>
          </li>
        ))}
      </ul>
    </ViewSection>
  );
}

type T = ReturnType<typeof useI18n>['t'];

/**
 * The action bar, as legacy `view_controls.js` builds it for each type and
 * right. Actions of later milestones show disabled, saying so.
 */
function actionsOf(p: ViewCardProps, settingsId: string, t: T): ViewAction[] {
  const { view } = p;
  const later = t('app_coming_soon');
  const vt = view.type === 'vt';
  const rt = view.type === 'rt';
  const cc = view.type === 'cc';
  const sm = view.type === 'sm';
  const vtAttr = vt && Boolean(view.vector?.attribute);
  const shared = view.projectId !== null && p.project !== null && view.projectId !== p.project;
  const edit = view.editable && !shared;
  const soon = (id: string, icon: ViewAction['icon'], label: string): ViewAction => ({ id, icon, label, disabled: true, hint: later });
  const out: ViewAction[] = [];
  if (sm) out.push(soon('story', I.readStory, t('btn_opt_start_story')));
  if (sm && edit) out.push(soon('edit-story', I.editStory, t('btn_opt_edit_story')));
  if (view.vector || rt) out.push({ id: 'zoom', icon: I.zoomAll, label: t('btn_opt_zoom_all'), onSelect: () => void p.tools.zoom(view) });
  if (view.vector) out.push(soon('zoom-visible', I.zoomFeatures, t('btn_opt_zoom_visible')));
  if (!sm) out.push({ id: 'reset', icon: I.reset, label: t('btn_opt_reset'), onSelect: p.onReset });
  if (vt || rt) {
    out.push({ id: 'settings', icon: I.settings, label: t('btn_opt_settings'), onSelect: p.onSettings, expanded: p.settingsOpen, controls: p.settingsOpen ? settingsId : undefined });
  }
  if (rt || cc || vtAttr) out.push(soon('download', I.download, t('btn_opt_download')));
  if (vtAttr) out.push(soon('code', I.code, t('btn_opt_code_integration')));
  if (vtAttr) out.push(soon('table', I.table, t('btn_opt_attribute_table')));
  if (edit) out.push(soon('edit', I.edit, t('btn_opt_edit_config')));
  if (edit && (vt || rt || cc)) out.push(soon('dashboard', I.dashboard, t('btn_opt_edit_dashboard')));
  if (edit && cc) out.push(soon('edit-code', I.editCode, t('btn_opt_edit_custom_code')));
  if (edit && vtAttr) out.push(soon('style', I.style, t('btn_opt_edit_style')));
  if (edit) out.push(soon('delete', I.remove, t('btn_opt_delete')));
  out.push(soon('share', I.share, t('btn_opt_share_to_project')));
  if (shared) out.push(soon('home', I.home, t('btn_opt_home_project')));
  return out;
}
