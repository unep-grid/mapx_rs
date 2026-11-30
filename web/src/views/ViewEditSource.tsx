// SPDX-License-Identifier: GPL-3.0-or-later
// The Source section of the view editor for a vector view (docs/views.md,
// "Editing a view"; legacy "Edit view" fields 6–11): the source layer
// (searched among the sources the caller may pick), its geometry as read
// from the layer ("Point (n = 2627)"), the attribute shown, the secondary
// attributes (popup, table, dashboard), and an optional mask layer. The
// layer's attributes are read when it is chosen; the API checks it all
// again and reads the types from the layer.
import { useCallback, useEffect, useState } from 'react';

import { ChipPicker, type PickerOption } from '@/components/chip-picker';
import { CheckRow, SelectField } from '@/components/form-fields';
import { SearchSelect, type SearchSelectOption } from '@/components/search-select';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';

import type { EditSource, SourceDraft, SourceInfo, ViewEditApi } from './edit';
import { resolveText } from './model';

const KIND_LABEL: Record<string, MessageKey> = {
  point: 'app_geometry_point',
  line: 'app_geometry_line',
  polygon: 'app_geometry_polygon',
};

type Read = { id: string; info: SourceInfo | null };

export function SourceSection({
  api,
  project,
  view,
  draft,
  onChange,
  error,
}: {
  api: ViewEditApi;
  project: string;
  view: string;
  draft: SourceDraft;
  onChange: (next: SourceDraft) => void;
  error: (field: string) => string | undefined;
}) {
  const { t, language } = useI18n();
  const [read, setRead] = useState<Read | null>(null);
  const [masked, setMasked] = useState(Boolean(draft.mask));
  const layerId = draft.layer?.id ?? null;
  // The chosen layer's geometry and attributes, read when it changes.
  useEffect(() => {
    if (!layerId) return;
    const abort = new AbortController();
    void api.sourceInfo(project, view, layerId, abort.signal).then((info) => {
      if (!abort.signal.aborted) setRead({ id: layerId, info });
    });
    return () => abort.abort();
  }, [api, project, view, layerId]);
  const info = read && read.id === layerId ? read.info : undefined;

  const option = useCallback(
    (s: EditSource): PickerOption => {
      const title = resolveText(s.title, language).text;
      return { id: s.id, label: title || s.id, hint: title ? s.id : undefined };
    },
    [language],
  );
  const search = useCallback(
    async (text: string, signal: AbortSignal) =>
      (await api.searchSources(project, view, text, signal)).map(option),
    [api, project, view, option],
  );
  const fromOption = (o: PickerOption, known: EditSource | null): EditSource =>
    known?.id === o.id ? known : { id: o.id, title: o.hint ? { [language]: o.label } : {} };

  const names = info?.attributes.map((a) => a.name) ?? [];
  const kindText = (k: { kind: string; count: number }) =>
    t('app_view_edit_geometry', {
      kind: t(KIND_LABEL[k.kind] ?? 'app_geometry_point'),
      count: k.count.toLocaleString(language),
    });
  return (
    <>
      <ChipPicker
        label={t('source_select_layer')}
        single
        value={draft.layer ? [option(draft.layer)] : []}
        onChange={(next) => {
          const o = next[0];
          const layer = o ? fromOption(o, draft.layer) : null;
          // Another layer: its attributes are others.
          const same = layer?.id === draft.layer?.id;
          onChange({
            ...draft,
            layer,
            attribute: same ? draft.attribute : '',
            attributes: same ? draft.attributes : [],
            geometry: same ? draft.geometry : '',
          });
        }}
        search={search}
        placeholder={t('app_view_edit_search_sources')}
        error={error('source.layer')}
      />
      {draft.layer && (
        <>
          {info?.geometry && info.geometry.kinds.length > 1 ? (
            // Several kinds in the layer: the one drawn is chosen (legacy).
            <SelectField
              label={t('source_select_geometry')}
              value={
                info.geometry.kinds.some((k) => k.kind === draft.geometry)
                  ? draft.geometry
                  : info.geometry.kind
              }
              onChange={(geometry) => onChange({ ...draft, geometry })}
              options={info.geometry.kinds.map((k) => ({ value: k.kind, label: kindText(k) }))}
              error={error('source.geometry')}
            />
          ) : (
            <div className="flex flex-col gap-1">
              <span className="text-small text-muted-foreground">
                {t('source_select_geometry')}
              </span>
              <p role="status" className="text-control">
                {info === undefined
                  ? t('app_view_edit_source_reading')
                  : info === null
                    ? t('app_view_edit_source_failed')
                    : info.geometry
                      ? kindText(info.geometry)
                      : t('app_view_edit_geometry_none')}
              </p>
            </div>
          )}
          <SearchSelect
            label={t('source_select_variable')}
            value={draft.attribute}
            onChange={(attribute) =>
              onChange({
                ...draft,
                attribute,
                attributes: draft.attributes.filter((a) => a !== attribute),
              })
            }
            placeholder={t('app_view_edit_choose_attribute')}
            options={[
              // The stored one, even when the layer no longer has it (the API says so).
              ...(draft.attribute && !names.includes(draft.attribute)
                ? [{ value: draft.attribute, label: draft.attribute }]
                : []),
              ...(info?.attributes.map((a): SearchSelectOption => ({
                value: a.name,
                label: a.name,
                meta: a.type,
              })) ?? []),
            ]}
            error={error('source.attribute')}
          />
          <ChipPicker
            label={t('source_select_variable_alt')}
            value={draft.attributes.map((a) => ({ id: a, label: a }))}
            onChange={(next) => onChange({ ...draft, attributes: next.map((o) => o.id) })}
            options={names.filter((n) => n !== draft.attribute).map((n) => ({ id: n, label: n }))}
          />
          <CheckRow
            label={t('view_add_overlap_layer')}
            hint={t('view_add_overlap_layer_desc')}
            checked={masked}
            onChange={(on) => {
              setMasked(on);
              if (!on) onChange({ ...draft, mask: null });
            }}
          />
          {masked && (
            <ChipPicker
              label={t('source_select_layer_mask')}
              single
              value={draft.mask ? [option(draft.mask)] : []}
              onChange={(next) => {
                const o = next[0];
                onChange({ ...draft, mask: o ? fromOption(o, draft.mask) : null });
              }}
              search={search}
              placeholder={t('app_view_edit_search_sources')}
              error={error('source.mask')}
            />
          )}
        </>
      )}
    </>
  );
}
