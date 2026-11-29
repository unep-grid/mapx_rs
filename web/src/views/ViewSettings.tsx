// SPDX-License-Identifier: GPL-3.0-or-later
// Settings section of an open view card (docs/views.md, "Filters"), legacy
// view settings: filter by values, numeric and time ranges, transparency.
// Shown below the action bar when its settings button is pressed; every
// change shows on the map at once (filter-store.ts → map-layers.ts). The
// legend filter is the legend itself (ViewCard.tsx).
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { useI18n } from '@/i18n/context';

import { filterTools, type ViewFilterState } from './filters';
import { useViews } from './store';
import { viewSummary, type ViewSummary } from './summary';
import type { ViewItem } from './types';

/** Days, for the time range (legacy step). */
const DAY = 24 * 60 * 60;

export function ViewSettingsSection({ view, id }: { view: ViewItem; id: string }) {
  const { t } = useI18n();
  const { filters, project } = useViews();
  const all = useSyncExternalStore(filters.subscribe, filters.getSnapshot);
  const current = all.get(view.id) ?? filters.get(view.id);
  const set = (patch: Partial<ViewFilterState>) => filters.set(view.id, patch);
  const tools = filterTools(view.vector);
  const needsSummary = tools.values || tools.numeric || tools.time;
  const [summary, setSummary] = useState<ViewSummary | null | 'loading'>(
    needsSummary && project ? 'loading' : null,
  );

  useEffect(() => {
    if (!needsSummary || !project) return;
    const abort = new AbortController();
    void viewSummary(project, view.id, abort.signal).then((s) => {
      if (!abort.signal.aborted) setSummary(s);
    });
    return () => abort.abort();
  }, [needsSummary, project, view.id]);

  const loaded = summary === 'loading' ? null : summary;
  return (
    <div id={id} data-slot="view-settings" className="flex flex-col gap-4 pb-2.5">
      {summary === 'loading' && (
        <p role="status" className="text-small text-muted-foreground">
          {t('stat_load_please_wait')}
        </p>
      )}
      {tools.values && loaded?.attribute?.kind === 'text' && (
        <ValuesFilter
          values={loaded.attribute.values}
          chosen={current.values}
          onChange={(values) => set({ values })}
        />
      )}
      {tools.numeric && loaded?.attribute?.kind === 'number' && (
        <RangeFilter
          label={t('btn_opt_numeric')}
          min={loaded.attribute.min}
          max={loaded.attribute.max}
          value={current.numeric}
          step={numericStep(loaded.attribute.min, loaded.attribute.max)}
          format={formatNumber}
          onChange={(numeric) => set({ numeric })}
        />
      )}
      {tools.time && loaded?.time && (
        <RangeFilter
          label={t('btn_opt_date')}
          min={loaded.time.min}
          max={loaded.time.max}
          value={current.time}
          step={DAY}
          format={formatDate}
          onChange={(time) => set({ time })}
        />
      )}
      <Transparency opacity={current.opacity} onChange={(opacity) => set({ opacity })} />
    </div>
  );
}

/** A labelled block of the settings: the label above, as legacy. */
function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-1.5">
      <span id={id} className="text-small">
        {label}
      </span>
      {children}
    </div>
  );
}

function ValuesFilter({
  values,
  chosen,
  onChange,
}: {
  values: readonly { value: string; count: number }[];
  chosen: readonly string[];
  onChange: (values: string[]) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q ? values.filter((v) => v.value.toLowerCase().includes(q)) : values;
  const toggle = (value: string, on: boolean) =>
    onChange(on ? [...chosen, value] : chosen.filter((x) => x !== value));
  return (
    <Field label={t('view_filter_by_values')} id={`${id}-h`}>
      <Input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label={t('app_filter_values')}
        placeholder={t('app_filter_values')}
      />
      <ul className="flex max-h-[135px] flex-col overflow-y-auto">
        {shown.slice(0, 200).map((v, i) => {
          const box = `${id}-${i}`;
          return (
            <li key={v.value} className="flex min-h-[27px] items-center gap-2 px-1">
              <Checkbox
                id={box}
                checked={chosen.includes(v.value)}
                onCheckedChange={(c) => toggle(v.value, c === true)}
              />
              <label htmlFor={box} dir="auto" className="min-w-0 flex-1 truncate text-body">
                {v.value}
              </label>
              <span className="text-small text-muted-foreground tabular-nums">{v.count}</span>
            </li>
          );
        })}
      </ul>
    </Field>
  );
}

function RangeFilter({
  label,
  min,
  max,
  step,
  value,
  format,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: readonly [number, number] | null;
  format: (n: number) => string;
  onChange: (range: [number, number] | null) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  // Legacy: a single value is widened by one on each side.
  const [lo, hi] = min === max ? [min - 1, max + 1] : [min, max];
  const [from, to] = value ?? [lo, hi];
  return (
    <Field label={label} id={`${id}-h`}>
      <output htmlFor={`${id}-s`} className="text-small tabular-nums">
        {format(from)} – {format(to)}
      </output>
      <Slider
        id={`${id}-s`}
        min={lo}
        max={hi}
        step={step}
        value={[from, to]}
        thumbLabels={[`${label}: ${t('app_range_from')}`, `${label}: ${t('app_range_to')}`]}
        onValueChange={([a, b]) => onChange(a === lo && b === hi ? null : [a ?? lo, b ?? hi])}
      />
      <div className="flex justify-between text-small text-muted-foreground tabular-nums">
        <span>{format(lo)}</span>
        <span>{format(hi)}</span>
      </div>
    </Field>
  );
}

function Transparency({
  opacity,
  onChange,
}: {
  opacity: number;
  onChange: (opacity: number) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const transparency = Math.round((1 - opacity) * 100);
  return (
    <Field label={t('btn_opt_transparency')} id={`${id}-h`}>
      <Slider
        min={0}
        max={100}
        step={1}
        value={[transparency]}
        aria-labelledby={`${id}-h`}
        onValueChange={([v]) => onChange(1 - (v ?? 0) / 100)}
      />
      <div className="flex justify-between text-small text-muted-foreground tabular-nums">
        <span>0%</span>
        <span>100%</span>
      </div>
    </Field>
  );
}

/** About a thousand steps over the range (legacy `(min + max) / 1000` fails for symmetric ranges). */
function numericStep(min: number, max: number): number {
  const span = max - min;
  if (span <= 0) return 1;
  const raw = span / 1000;
  return Number.isInteger(min) && Number.isInteger(max)
    ? Math.max(1, Math.round(raw))
    : 10 ** Math.floor(Math.log10(raw));
}

const formatNumber = (n: number): string =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(n);

/** Seconds since 1970 as a date (UTC, as stored). */
const formatDate = (s: number): string => new Date(s * 1000).toISOString().slice(0, 10);
