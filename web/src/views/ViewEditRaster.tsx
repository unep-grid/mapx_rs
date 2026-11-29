// SPDX-License-Identifier: GPL-3.0-or-later
// The Raster section of the view editor for a raster view (docs/views.md,
// "Editing a view"; legacy raster URL editor): the tiles endpoint (WMS
// GetMap with `{bbox-epsg-3857}`, or a `{z}/{x}/{y}` template), the legend
// image, the tile size, the mirror flag, the legend titles and the
// external metadata source. "Test" loads the zoom 0 tile and the legend as
// images in the browser (no request through MapX: the server never fetches
// these URLs), only when asked.
import { useCallback, useState } from 'react';

import { ChipPicker, type PickerOption } from '@/components/chip-picker';
import { CheckRow, I18nField, SelectField, TextField } from '@/components/form-fields';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/context';

import { type EditSource, type RasterDraft, sampleTile, urlOk, type ViewEditApi } from './edit';
import { resolveText } from './model';
import { WmsHelper } from './ViewEditWms';

type Probe = 'loading' | 'ok' | 'failed';

export function RasterSection({
  pickMetadata = true,
  api,
  project,
  view,
  draft,
  onChange,
  error,
}: {
  /** The caller may choose the metadata source (publishers). */
  pickMetadata?: boolean;
  api: ViewEditApi;
  project: string;
  view: string;
  draft: RasterDraft;
  onChange: (next: RasterDraft) => void;
  error: (field: string) => string | undefined;
}) {
  const { t, language } = useI18n();
  /** The URLs tested last, and how each loaded. */
  const [test, setTest] = useState<{
    /** A new run each click: fresh images, fresh load events. */
    run: number;
    tile: string;
    legend: string;
    tileState: Probe;
    legendState: Probe;
  } | null>(null);

  const option = useCallback(
    (s: EditSource): PickerOption => {
      const title = resolveText(s.title, language).text;
      return { id: s.id, label: title || s.id, hint: title ? s.id : undefined };
    },
    [language],
  );
  const search = useCallback(
    async (text: string, signal: AbortSignal) =>
      (await api.searchSources(project, view, text, signal, 'external')).map(option),
    [api, project, view, option],
  );
  const set = (patch: Partial<RasterDraft>) => {
    onChange({ ...draft, ...patch });
    // A changed URL is not the one tested.
    if ('tiles' in patch || 'legend' in patch) setTest(null);
  };
  const tiles = draft.tiles.trim();
  const legend = draft.legend.trim();
  const canTest = urlOk(tiles) && (!legend || urlOk(legend));
  const probeText = (s: Probe) =>
    s === 'ok'
      ? t('app_view_edit_test_ok')
      : s === 'failed'
        ? t('app_view_edit_test_failed')
        : t('app_view_edit_test_loading');
  return (
    <>
      <TextField
        label={t('source_raster_tile_url')}
        multiline
        rows={3}
        value={draft.tiles}
        onChange={(v) => set({ tiles: v })}
        hint={t('app_view_edit_tiles_hint')}
        error={error('raster.tiles')}
        required
      />
      <TextField
        label={t('source_raster_tile_legend')}
        multiline
        rows={2}
        value={draft.legend}
        onChange={(v) => set({ legend: v })}
        error={error('raster.legend')}
      />
      <SelectField
        label={t('source_raster_tile_size')}
        value={String(draft.tileSize)}
        onChange={(v) => set({ tileSize: v === '256' ? 256 : 512 })}>
        <option value="256">256</option>
        <option value="512">512</option>
      </SelectField>
      <WmsHelper
        tileSize={draft.tileSize}
        onGenerate={({ tiles: generated, legend: legendGenerated }) =>
          set({ tiles: generated, legend: legendGenerated })
        }
      />
      <CheckRow
        label={t('tool_mirror_enable')}
        hint={t('app_view_edit_mirror_hint')}
        checked={draft.useMirror}
        onChange={(on) => set({ useMirror: on })}
      />
      <div className="flex flex-col items-start gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!canTest}
          onClick={() =>
            setTest((p) => ({
              run: (p?.run ?? 0) + 1,
              tile: sampleTile(tiles),
              legend,
              tileState: 'loading',
              legendState: legend ? 'loading' : 'ok',
            }))
          }>
          {t('app_view_edit_test')}
        </Button>
        {test && (
          <div key={test.run} className="flex w-full flex-wrap gap-4" data-slot="raster-test">
            <figure className="flex flex-col gap-1">
              <img
                src={test.tile}
                alt={t('app_view_edit_test_tile')}
                referrerPolicy="no-referrer"
                className="size-32 rounded-[5px] border border-input object-contain"
                onLoad={() => setTest((p) => p && { ...p, tileState: 'ok' })}
                onError={() => setTest((p) => p && { ...p, tileState: 'failed' })}
              />
              <figcaption role="status" className="text-meta text-muted-foreground">
                {t('app_view_edit_test_tile')}: {probeText(test.tileState)}
              </figcaption>
            </figure>
            {test.legend && (
              <figure className="flex flex-col gap-1">
                <img
                  src={test.legend}
                  alt={t('app_view_edit_test_legend')}
                  referrerPolicy="no-referrer"
                  className="max-h-32 max-w-48 rounded-[5px] border border-input object-contain"
                  onLoad={() => setTest((p) => p && { ...p, legendState: 'ok' })}
                  onError={() => setTest((p) => p && { ...p, legendState: 'failed' })}
                />
                <figcaption role="status" className="text-meta text-muted-foreground">
                  {t('app_view_edit_test_legend')}: {probeText(test.legendState)}
                </figcaption>
              </figure>
            )}
          </div>
        )}
      </div>
      <I18nField
        label={t('schema_style_title_legend')}
        field="raster.legendTitles"
        values={draft.legendTitles}
        onChange={(v) => set({ legendTitles: v })}
        error={error}
      />
      <fieldset disabled={!pickMetadata} className="flex min-w-0 flex-col">
        <ChipPicker
          label={t('app_view_edit_metadata')}
          hint={t('app_view_edit_metadata_hint')}
          single
          value={draft.metadata ? [option(draft.metadata)] : []}
          onChange={(next) => {
            const o = next[0];
            set({
              metadata: o
                ? draft.metadata?.id === o.id
                  ? draft.metadata
                  : { id: o.id, title: o.hint ? { [language]: o.label } : {} }
                : null,
            });
          }}
          search={search}
          placeholder={t('app_view_edit_search_metadata')}
          error={error('raster.metadata')}
        />
      </fieldset>
    </>
  );
}
