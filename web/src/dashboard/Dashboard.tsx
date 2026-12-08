// SPDX-License-Identifier: GPL-3.0-or-later
// The dashboard of the switched-on views (docs/views.md, "Dashboard"): one
// card per widget, in the order the views were switched on. A widget is
// mounted with its view and unmounted when the view goes, the panel open or
// not; one that throws shows an error in its card, the others go on.
import {
  Component,
  type ReactNode,
  Suspense,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';

import { DashboardPanel, WidgetCard } from '@/components/dashboard';
import { useI18n } from '@/i18n/context';
import { inspectStore } from '@/shell/inspect-store';
import { resolveText } from '@/views/model';
import { useViews } from '@/views/store';
import type { ViewItem } from '@/views/types';
import { viewType } from '@/views/view-types';

import { FeatureInspectWidgetCard } from './FeatureInspectWidget';
import { WIDGETS } from './registry';
import { LEGACY_WIDGET, type WidgetRegistry, type WidgetSpec } from './widgets';

/** The widgets of a view: those of its type, then those of its stored dashboard. */
function widgetsOf(view: ViewItem): readonly WidgetSpec[] {
  const own = viewType(view.type).widgets?.(view) ?? [];
  const stored = view.dashboard?.widgets ?? [];
  return own.length === 0 ? stored : stored.length === 0 ? own : [...own, ...stored];
}

interface Entry {
  view: ViewItem;
  spec: WidgetSpec;
}

/** Catches what one widget throws, so the dashboard and the map go on. */
class WidgetBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function WidgetHost({ view, spec, registry }: Entry & { registry: WidgetRegistry }) {
  const { t, language } = useI18n();
  const title = resolveText(view.title, language);
  const card = {
    title: <span lang={title.lang ?? undefined}>{title.text}</span>,
    width: spec.width,
    height: spec.height,
  };
  // Not run: its width kept, its height that of the note.
  if (spec.kind === LEGACY_WIDGET)
    return <WidgetCard {...card} height="auto" notice={t('app_dashboard_legacy')} />;
  const Widget = registry[spec.kind];
  if (!Widget) return <WidgetCard {...card} notice={t('app_dashboard_unknown')} />;
  return (
    <WidgetBoundary fallback={<WidgetCard {...card} error={t('app_dashboard_failed')} />}>
      <WidgetCard {...card}>
        {/* A heavy widget is a lazy module: its card shows while it loads. */}
        <Suspense fallback={null}>
          <Widget view={view} spec={spec} />
        </Suspense>
      </WidgetCard>
    </WidgetBoundary>
  );
}

export interface DashboardProps {
  /** Id of the panel (the handle's aria-controls). */
  id: string;
  /** Built-in widgets by kind (tests give their own). */
  registry?: WidgetRegistry;
  className?: string;
}

export function Dashboard({ id, registry = WIDGETS, className }: DashboardProps) {
  const { t } = useI18n();
  const { views, active } = useViews();
  const ids = useSyncExternalStore(active.subscribe, active.getSnapshot);
  const inspect = useSyncExternalStore(inspectStore.subscribe, inspectStore.getSnapshot);
  const [open, setOpen] = useState(false);

  const entries = useMemo<Entry[]>(() => {
    if (!views) return [];
    const byId = new Map(views.map((v) => [v.id, v]));
    return ids.flatMap((vid) => {
      const view = byId.get(vid);
      return view ? widgetsOf(view).map((spec) => ({ view, spec })) : [];
    });
  }, [views, ids]);

  const totalCount = entries.length + (inspect ? 1 : 0);

  // Open the dashboard when a new map click produces inspected features.
  const inspectSeq = inspect?.seq ?? 0;
  const [prevInspectSeq, setPrevInspectSeq] = useState(0);
  if (inspectSeq !== prevInspectSeq) {
    setPrevInspectSeq(inspectSeq);
    if (inspectSeq > 0) setOpen(true);
    else if (entries.length === 0) setOpen(false);
  }

  // When the views with widgets change (adjusted while rendering, not in an
  // effect): a view switched on whose widgets ask for it opens the dashboard,
  // unless its dashboard says closed; the last widget gone, it starts closed again.
  const shownKey = [...new Set(entries.map((e) => e.view.id))].join('\n');
  const [prevKey, setPrevKey] = useState('');
  if (shownKey !== prevKey) {
    setPrevKey(shownKey);
    const before = new Set(prevKey.split('\n'));
    if (totalCount === 0) setOpen(false);
    else if (
      entries.some((e) => !before.has(e.view.id) && e.spec.opens && !e.view.dashboard?.closed)
    )
      setOpen(true);
  }

  // The layout of the last view switched on that has a stored dashboard.
  const layout = entries.findLast((e) => e.view.dashboard)?.view.dashboard?.layout ?? 'fit';

  return (
    <DashboardPanel
      id={id}
      label={t('app_dashboard')}
      open={open}
      onOpenChange={setOpen}
      count={totalCount}
      layout={layout}
      className={className}>
      {inspect && <FeatureInspectWidgetCard snapshot={inspect} />}
      {entries.map((e) => (
        <WidgetHost key={`${e.view.id}:${e.spec.key}`} {...e} registry={registry} />
      ))}
    </DashboardPanel>
  );
}
