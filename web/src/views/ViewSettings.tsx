// SPDX-License-Identifier: GPL-3.0-or-later
// Settings of an active view (docs/views.md, "Filters"), legacy view
// settings: legend classes, values, numeric and time ranges, transparency.
// A non-modal panel over the map: the map stays usable while filtering, and
// every change shows at once (filter-store.ts → map-layers.ts).
import { Dialog as DialogPrimitive } from 'radix-ui';
import { X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { dialogCloseClass } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { useI18n } from '@/i18n/context';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';

import { vectorLegend } from '../map/vector-style';
import { filterTools, type ViewFilterState } from './filters';
import { resolveText } from './model';
import { useViews } from './store';
import { viewSummary, type ViewSummary } from './summary';
import type { ViewItem } from './types';

/** Days, for the time range (legacy step). */
const DAY = 24 * 60 * 60;

export function ViewSettings({ view, title, onClose }: { view: ViewItem | null; title: string; onClose: (view: string) => void }) {
  const { t } = useI18n();
  // The view of the panel: `view` is already null when focus returns.
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (view) last.current = view.id;
  }, [view]);
  return (
    <DialogPrimitive.Root open={view !== null} modal={false} onOpenChange={(open) => !open && view && onClose(view.id)}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          data-slot="view-settings"
          // The map stays usable: a click on it does not close the panel.
          onInteractOutside={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => {
            const id = last.current;
            const row = id && document.querySelector<HTMLElement>(`[role="treeitem"][data-view-id="${CSS.escape(id)}"]`);
            if (row) {
              e.preventDefault();
              row.focus();
            }
          }}
          className={cn(
            cardClass,
            'fixed top-[15px] end-[160px] z-40 flex max-h-[calc(100dvh-30px)] w-[320px] flex-col overflow-y-auto bg-background text-foreground',
            'max-sm:inset-x-4 max-sm:top-auto max-sm:bottom-4 max-sm:end-auto max-sm:w-auto max-sm:max-h-[60dvh]',
          )}
        >
          <div className="flex flex-col gap-0.5 border-b border-input px-4 py-2.5 pe-10">
            <DialogPrimitive.Title className="text-body">{t('btn_opt_settings')}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="truncate text-small text-muted-foreground" dir="auto">
              {title}
            </DialogPrimitive.Description>
          </div>
          {view && <SettingsBody key={view.id} view={view} />}
          <DialogPrimitive.Close className={dialogCloseClass}>
            <X aria-hidden="true" />
            <span className="sr-only">{t('btn_close')}</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function SettingsBody({ view }: { view: ViewItem }) {
  const { t } = useI18n();
  const { filters, project } = useViews();
  const all = useSyncExternalStore(filters.subscribe, filters.getSnapshot);
  const state = all.get(view.id);
  const current = state ?? filters.get(view.id);
  const set = (patch: Partial<ViewFilterState>) => filters.set(view.id, patch);
  const tools = filterTools(view.vector);
  const needsSummary = tools.values || tools.numeric || tools.time;
  const [summary, setSummary] = useState<ViewSummary | null | 'loading'>(needsSummary && project ? 'loading' : null);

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
    <div className="flex flex-col gap-5 px-4 py-3 text-small">
      {tools.legend && view.vector && <LegendFilter view={view} chosen={current.legend} onChange={(legend) => set({ legend })} />}
      {summary === 'loading' && <p role="status">{t('stat_load_please_wait')}</p>}
      {tools.values && loaded?.attribute?.kind === 'text' && (
        <ValuesFilter values={loaded.attribute.values} chosen={current.values} onChange={(values) => set({ values })} />
      )}
      {tools.numeric && loaded?.attribute?.kind === 'number' && (
        <RangeFilter
          label={t('btn_opt_numeric')}
          min={loaded.attribute.min}
          max={loaded.attribute.max}
          value={current.numeric}
          step={numericStep(loaded.attribute.min, loaded.attribute.max)}
          format={(n) => formatNumber(n)}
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
          format={(s) => formatDate(s)}
          onChange={(time) => set({ time })}
        />
      )}
      <Transparency opacity={current.opacity} onChange={(opacity) => set({ opacity })} />
      <div>
        <Button variant="secondary" size="sm" onClick={() => filters.reset(view.id)} disabled={!state}>
          {t('btn_opt_reset')}
        </Button>
      </div>
    </div>
  );
}

function Section({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5">
      <h3 id={id} className="border-b border-border pb-0.5 text-small text-muted-foreground">
        {label}
      </h3>
      {children}
    </section>
  );
}

function LegendFilter({ view, chosen, onChange }: { view: ViewItem; chosen: readonly number[]; onChange: (legend: number[]) => void }) {
  const { t, language } = useI18n();
  const id = useId();
  const items = useMemo(() => (view.vector ? vectorLegend(view.vector) : []), [view.vector]);
  const toggle = (i: number, on: boolean) => onChange(on ? [...chosen, i].sort((a, b) => a - b) : chosen.filter((x) => x !== i));
  return (
    <Section label={t('fold_view_legend')} id={`${id}-h`}>
      <ul className="flex flex-col">
        {items.map((item, i) => {
          const box = `${id}-${i}`;
          return (
            <li key={box} className="flex min-h-[27px] items-center gap-2">
              <Checkbox id={box} checked={chosen.includes(i)} onCheckedChange={(c) => toggle(i, c === true)} />
              <span
                aria-hidden="true"
                className={cn('shrink-0 border forced-color-adjust-none', item.geometry === 'point' ? 'size-3.5 rounded-full' : item.geometry === 'line' ? 'h-[3px] w-5' : 'size-4')}
                style={{ backgroundColor: item.fill, borderColor: item.border ?? 'transparent' }}
              />
              <label htmlFor={box} dir="auto" className="min-w-0 truncate text-body">
                {resolveText(item.label, language).text || item.value}
              </label>
            </li>
          );
        })}
      </ul>
    </Section>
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
  const toggle = (value: string, on: boolean) => onChange(on ? [...chosen, value] : chosen.filter((x) => x !== value));
  return (
    <Section label={t('view_filter_by_values')} id={`${id}-h`}>
      <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-labelledby={`${id}-h`} placeholder={t('app_filter_values')} />
      <ul className="flex max-h-48 flex-col overflow-y-auto">
        {shown.slice(0, 200).map((v, i) => {
          const box = `${id}-${i}`;
          return (
            <li key={v.value} className="flex min-h-[27px] items-center gap-2">
              <Checkbox id={box} checked={chosen.includes(v.value)} onCheckedChange={(c) => toggle(v.value, c === true)} />
              <label htmlFor={box} dir="auto" className="min-w-0 flex-1 truncate text-body">
                {v.value}
              </label>
              <span className="text-muted-foreground tabular-nums">{v.count}</span>
            </li>
          );
        })}
      </ul>
    </Section>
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
    <Section label={label} id={`${id}-h`}>
      <output htmlFor={`${id}-s`} className="tabular-nums">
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
      <div className="flex justify-between text-muted-foreground tabular-nums">
        <span>{format(lo)}</span>
        <span>{format(hi)}</span>
      </div>
    </Section>
  );
}

function Transparency({ opacity, onChange }: { opacity: number; onChange: (opacity: number) => void }) {
  const { t } = useI18n();
  const id = useId();
  const transparency = Math.round((1 - opacity) * 100);
  return (
    <Section label={t('btn_opt_transparency')} id={`${id}-h`}>
      <output htmlFor={`${id}-s`} className="tabular-nums">
        {transparency}%
      </output>
      <Slider id={`${id}-s`} min={0} max={100} step={1} value={[transparency]} aria-labelledby={`${id}-h`} onValueChange={([v]) => onChange(1 - (v ?? 0) / 100)} />
      <div className="flex justify-between text-muted-foreground tabular-nums">
        <span>0%</span>
        <span>100%</span>
      </div>
    </Section>
  );
}

/** About a thousand steps over the range (legacy `(min + max) / 1000`, which fails for symmetric ranges). */
function numericStep(min: number, max: number): number {
  const span = max - min;
  if (span <= 0) return 1;
  const raw = span / 1000;
  const p = 10 ** Math.floor(Math.log10(raw));
  return Number.isInteger(min) && Number.isInteger(max) ? Math.max(1, Math.round(raw)) : p;
}

const formatNumber = (n: number): string => new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(n);

/** Seconds since 1970 as a date (UTC, as stored). */
const formatDate = (s: number): string => new Date(s * 1000).toISOString().slice(0, 10);
