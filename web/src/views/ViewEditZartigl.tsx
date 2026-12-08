// SPDX-License-Identifier: GPL-3.0-or-later
// The Layer section of the view editor for a 4D cube view (docs/views.md,
// "Zartigl views"): catalog layer, source, date window (all, trailing or
// custom start/end), initial date & depth, and GeoVideo playback settings.
// The style has its own window (`ZartiglStyleWindow`).
import { useEffect, useState } from 'react';

import { FormSection, SelectField, SwitchRow, TextField } from '@/components/form-fields';
import { SearchSelect, type SearchSelectOption } from '@/components/search-select';
import { SegmentedControl } from '@/components/segmented-control';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';

import { type CatalogLayer, catalogLayer, searchLayers } from '../zartigl/catalog';
import { numberFormat } from '../zartigl/format';
import type { ZartiglSpec } from '../zartigl/spec';
import { resolveText } from './model';

const SOURCE_LABEL: Record<string, MessageKey> = {
  auto: 'app_zartigl_source_auto',
  geovideo: 'app_zartigl_source_geovideo',
  zarr: 'app_zartigl_source_zarr',
  wmts: 'app_zartigl_source_wmts',
};

/** Windows offered: the last days, months, a year; '' all dates; 'custom' start/end. */
const WINDOWS: readonly { value: string; label: MessageKey }[] = [
  { value: '', label: 'app_zartigl_window_all' },
  { value: 'P7D', label: 'app_zartigl_window_p7d' },
  { value: 'P1M', label: 'app_zartigl_window_p1m' },
  { value: 'P3M', label: 'app_zartigl_window_p3m' },
  { value: 'P1Y', label: 'app_zartigl_window_p1y' },
  { value: 'custom', label: 'app_zartigl_window_custom' },
];
const CUSTOM = 'custom';
const SPEEDS: readonly number[] = [0.25, 0.5, 1, 2, 4, 8, 16];

/** YYYY-MM-DD prefix of an ISO date string for `<input type="date">`. */
const dateInputValue = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : '');

export function ZartiglSection({
  draft,
  onChange,
  error,
}: {
  draft: ZartiglSpec;
  onChange: (next: ZartiglSpec) => void;
  error: (key: string) => string | undefined;
}) {
  const { t, language } = useI18n();
  const [resolved, setResolved] = useState<{ forLayer: string; layer: CatalogLayer | null } | null>(
    null,
  );
  const [customDates, setCustomDates] = useState(() =>
    Boolean(draft.timeRange && !('trailing' in draft.timeRange)),
  );
  const [depthState, setDepthState] = useState<{ synced: number | null; text: string }>(() => ({
    synced: draft.depth,
    text: draft.depth !== null ? String(draft.depth) : '',
  }));
  // Keep depth input aligned if `draft.depth` changes externally (e.g. reload or layer switch).
  const depthText =
    depthState.synced === draft.depth
      ? depthState.text
      : draft.depth !== null
        ? String(draft.depth)
        : '';
  const depthTrimmed = depthText.trim().replace(',', '.');
  const depthInvalid = depthTrimmed !== '' && !Number.isFinite(Number(depthTrimmed));

  const option = (l: CatalogLayer): SearchSelectOption => {
    const title = resolveText(l.title, language).text;
    return { value: l.id, label: title || l.id, meta: l.category };
  };

  useEffect(() => {
    let live = true;
    const wanted = draft.layer;
    if (!wanted) return;
    void catalogLayer(wanted).then((l) => {
      if (live) setResolved({ forLayer: wanted, layer: l });
    });
    return () => {
      live = false;
    };
  }, [draft.layer]);
  const shown = resolved && resolved.forLayer === draft.layer ? resolved.layer : null;

  const sources = ['auto', ...(shown?.sources ?? [])].filter((s) => s in SOURCE_LABEL);
  const hasGeoVideo =
    (!shown || shown.sources.includes('geovideo')) &&
    draft.source !== 'zarr' &&
    draft.source !== 'wmts';

  const range = draft.timeRange;
  const trailing = range && 'trailing' in range ? range.trailing : null;
  const bounded = range && !('trailing' in range) ? range : null;
  const presetTrailing = trailing && WINDOWS.some((w) => w.value === trailing);
  const windowValue = customDates || bounded ? CUSTOM : !range ? '' : trailing ? trailing : CUSTOM;
  const windowOptions = [
    ...WINDOWS.map((w) => ({ value: w.value, label: t(w.label) })),
    ...(trailing && !presetTrailing ? [{ value: trailing, label: trailing }] : []),
  ];

  const setBounded = (patch: { start?: string; end?: string }) => {
    const start = (patch.start !== undefined ? patch.start : (bounded?.start ?? '')).trim();
    const end = (patch.end !== undefined ? patch.end : (bounded?.end ?? '')).trim();
    onChange({
      ...draft,
      timeRange: start || end ? { ...(start ? { start } : {}), ...(end ? { end } : {}) } : null,
    });
  };

  const formatSpeed = numberFormat(language);
  const speedOptions = [
    { value: '', label: t('app_zartigl_speed_default') },
    ...SPEEDS.map((sp) => ({
      value: String(sp),
      label: t('app_zartigl_speed_value', { speed: formatSpeed(sp) }),
    })),
  ];

  return (
    <FormSection title={t('app_zartigl_section')}>
      <SearchSelect
        label={t('app_zartigl_layer')}
        placeholder={t('app_zartigl_layer_search')}
        value={draft.layer ? (shown ? option(shown) : draft.layer) : null}
        onChange={(id) => {
          if (!id || id === draft.layer) return;
          setDepthState({ synced: null, text: '' });
          onChange({ ...draft, layer: id, source: 'auto', style: {}, depth: null, time: null });
        }}
        search={async (text) => (await searchLayers(text)).map(option)}
        error={error('zartigl.layer')}
      />
      {sources.length > 1 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-small text-muted-foreground">{t('app_zartigl_source_hint')}</p>
          <SegmentedControl
            aria-label={t('app_zartigl_source')}
            value={sources.includes(draft.source) ? draft.source : 'auto'}
            onValueChange={(source) => onChange({ ...draft, source })}
            options={sources.map((s) => ({
              value: s,
              label: t(SOURCE_LABEL[s] ?? 'app_zartigl_source_auto'),
            }))}
          />
        </div>
      )}
      <SelectField
        label={t('app_zartigl_window')}
        value={windowValue}
        onChange={(v) => {
          if (v === CUSTOM) {
            setCustomDates(true);
            if (trailing) onChange({ ...draft, timeRange: null });
            return;
          }
          setCustomDates(false);
          onChange({ ...draft, timeRange: v ? { trailing: v } : null });
        }}
        options={windowOptions}
      />
      {windowValue === CUSTOM && (
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('app_zartigl_window_start')}
            type="date"
            value={dateInputValue(bounded?.start)}
            onChange={(start) => setBounded({ start })}
          />
          <TextField
            label={t('app_zartigl_window_end')}
            type="date"
            value={dateInputValue(bounded?.end)}
            onChange={(end) => setBounded({ end })}
          />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label={t('app_zartigl_initial_time')}
          type="date"
          value={dateInputValue(draft.time)}
          onChange={(v) => onChange({ ...draft, time: v.trim() || null })}
        />
        <TextField
          label={t('app_zartigl_initial_depth')}
          inputMode="decimal"
          value={depthText}
          error={depthInvalid ? t('app_raster_issue_number') : undefined}
          onChange={(v) => {
            const trimmed = v.trim().replace(',', '.');
            if (!trimmed) {
              setDepthState({ synced: null, text: v });
              onChange({ ...draft, depth: null });
              return;
            }
            const parsed = Number(trimmed);
            if (Number.isFinite(parsed)) {
              setDepthState({ synced: parsed, text: v });
              onChange({ ...draft, depth: parsed });
            } else {
              setDepthState({ synced: draft.depth, text: v });
            }
          }}
        />
      </div>
      {hasGeoVideo && (
        <>
          <SelectField
            label={t('app_zartigl_speed')}
            value={draft.geoVideo.stepsPerSecond ? String(draft.geoVideo.stepsPerSecond) : ''}
            onChange={(v) => {
              const next = { ...draft.geoVideo };
              if (v) next.stepsPerSecond = Number(v);
              else delete next.stepsPerSecond;
              onChange({ ...draft, geoVideo: next });
            }}
            options={speedOptions}
          />
          <SwitchRow
            label={t('app_zartigl_autoplay')}
            checked={draft.geoVideo.autoplay ?? false}
            onChange={(autoplay) =>
              onChange({ ...draft, geoVideo: { ...draft.geoVideo, autoplay } })
            }
          />
          <SwitchRow
            label={t('app_zartigl_loop')}
            checked={draft.geoVideo.loop ?? true}
            onChange={(loop) => onChange({ ...draft, geoVideo: { ...draft.geoVideo, loop } })}
          />
        </>
      )}
    </FormSection>
  );
}
