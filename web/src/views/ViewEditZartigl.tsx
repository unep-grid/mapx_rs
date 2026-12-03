// SPDX-License-Identifier: GPL-3.0-or-later
// The Layer section of the view editor for a 4D cube view (docs/views.md,
// "Zartigl views"): the catalog layer (searched as one types, the choice a
// chip), the source among those it offers, the dates shown, and playback on
// opening. The style has its own window.
import { useEffect, useState } from 'react';

import { FormSection, SelectField, SwitchRow } from '@/components/form-fields';
import { SearchSelect, type SearchSelectOption } from '@/components/search-select';
import { SegmentedControl } from '@/components/segmented-control';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';

import { type CatalogLayer, catalogLayer, searchLayers } from '../zartigl/catalog';
import type { ZartiglSpec } from '../zartigl/spec';
import { resolveText } from './model';

const SOURCE_LABEL: Record<string, MessageKey> = {
  auto: 'app_zartigl_source_auto',
  geovideo: 'app_zartigl_source_geovideo',
  zarr: 'app_zartigl_source_zarr',
  wmts: 'app_zartigl_source_wmts',
};

/** Windows offered: the last days, months, a year; '' all dates. */
const WINDOWS: readonly { value: string; label: MessageKey }[] = [
  { value: '', label: 'app_zartigl_window_all' },
  { value: 'P7D', label: 'app_zartigl_window_p7d' },
  { value: 'P1M', label: 'app_zartigl_window_p1m' },
  { value: 'P3M', label: 'app_zartigl_window_p3m' },
  { value: 'P1Y', label: 'app_zartigl_window_p1y' },
];
const CUSTOM = 'custom';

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
  const [layer, setLayer] = useState<CatalogLayer | null>(null);
  const option = (l: CatalogLayer): SearchSelectOption => {
    const title = resolveText(l.title, language).text;
    return { value: l.id, label: title || l.id, meta: l.category };
  };

  // The chosen layer, read from the catalog (its title, its sources).
  useEffect(() => {
    let live = true;
    if (!draft.layer) return;
    void catalogLayer(draft.layer).then((l) => {
      if (live) setLayer(l);
    });
    return () => {
      live = false;
    };
  }, [draft.layer]);
  const shown = layer && layer.id === draft.layer ? layer : null;

  const sources = ['auto', ...(shown?.sources ?? [])].filter((s) => s in SOURCE_LABEL);
  const range = draft.timeRange;
  const trailing = range && 'trailing' in range ? range.trailing : null;
  const windowValue = !range
    ? ''
    : trailing && WINDOWS.some((w) => w.value === trailing)
      ? trailing
      : CUSTOM;
  const windows = [
    ...WINDOWS.map((w) => ({ value: w.value, label: t(w.label) })),
    ...(windowValue === CUSTOM ? [{ value: CUSTOM, label: t('app_zartigl_window_custom') }] : []),
  ];

  return (
    <FormSection title={t('app_zartigl_section')}>
      <SearchSelect
        label={t('app_zartigl_layer')}
        placeholder={t('app_zartigl_layer_search')}
        value={draft.layer ? (shown ? option(shown) : draft.layer) : null}
        onChange={(id) => {
          if (!id || id === draft.layer) return;
          // Another layer: its own source and style.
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
          if (v === CUSTOM) return;
          onChange({ ...draft, timeRange: v ? { trailing: v } : null });
        }}
        options={windows}
      />
      <SwitchRow
        label={t('app_zartigl_autoplay')}
        checked={draft.geoVideo.autoplay ?? false}
        onChange={(autoplay) => onChange({ ...draft, geoVideo: { ...draft.geoVideo, autoplay } })}
      />
      <SwitchRow
        label={t('app_zartigl_loop')}
        checked={draft.geoVideo.loop ?? true}
        onChange={(loop) => onChange({ ...draft, geoVideo: { ...draft.geoVideo, loop } })}
      />
    </FormSection>
  );
}
