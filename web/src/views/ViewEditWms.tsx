// SPDX-License-Identifier: GPL-3.0-or-later
// The WMS configurator of the raster editor (legacy "WMS configurator"):
// a service address, its layers read by the browser (wms.ts: fetched and
// parsed in a worker), one layer picked, and its tile and legend URLs
// generated into the raster fields. Folded until asked.
import { useEffect, useRef, useState } from 'react';

import { ChipPicker, type PickerOption } from '@/components/chip-picker';
import { TextField } from '@/components/form-fields';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';

import { type LayersResult, legendUrl, serviceOk, tileUrl, wmsLayers, type WmsLayer } from './wms';

const ERRORS: Record<string, MessageKey> = {
  network: 'app_wms_error_network',
  too_large: 'app_wms_error_too_large',
  not_wms: 'app_wms_error_not_wms',
  timeout: 'app_wms_error_timeout',
};

type Loaded =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'done'; layers: WmsLayer[]; from: string }
  | { state: 'failed'; error: string };

export function WmsHelper({
  tileSize,
  onGenerate,
  load = wmsLayers,
}: {
  tileSize: 256 | 512;
  onGenerate: (urls: { tiles: string; legend: string }) => void;
  load?: (service: string, signal: AbortSignal) => Promise<LayersResult>;
}) {
  const { t } = useI18n();
  const [service, setService] = useState('');
  const [loaded, setLoaded] = useState<Loaded>({ state: 'idle' });
  const [layer, setLayer] = useState<PickerOption | null>(null);
  const [said, setSaid] = useState('');
  const current = useRef<AbortController | null>(null);
  // Closed while loading: the worker stops.
  useEffect(() => () => current.current?.abort(), []);
  // Another address: what was read from the last one goes.
  const changeService = (next: string) => {
    current.current?.abort();
    setService(next);
    setLoaded({ state: 'idle' });
    setLayer(null);
    setSaid('');
  };

  const getLayers = () => {
    current.current?.abort();
    const abort = new AbortController();
    current.current = abort;
    setLoaded({ state: 'loading' });
    setLayer(null);
    setSaid('');
    void load(service.trim(), abort.signal).then((r) => {
      if (abort.signal.aborted) return;
      setLoaded(
        r.ok
          ? { state: 'done', layers: r.layers, from: service.trim() }
          : { state: 'failed', error: r.error },
      );
    });
  };
  const options =
    loaded.state === 'done'
      ? loaded.layers.map((l) => ({ id: l.name, label: l.title, hint: l.name }))
      : [];
  const status =
    loaded.state === 'loading'
      ? t('raster_url_wms_loading_layers')
      : loaded.state === 'failed'
        ? t(ERRORS[loaded.error] ?? 'app_wms_error_network')
        : loaded.state === 'done'
          ? loaded.layers.length
            ? `${t('raster_url_wms_layers_loaded')}: ${loaded.layers.length}`
            : t('raster_url_wms_no_layers')
          : t('raster_url_wms_select_layer');
  return (
    <details className="rounded-[5px] border border-input px-3 py-2" data-slot="wms-helper">
      <summary className="cursor-pointer text-small text-muted-foreground">
        {t('app_wms_helper')}
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        <TextField
          label={t('app_wms_service')}
          type="url"
          value={service}
          onChange={changeService}
          hint={t('app_wms_service_hint')}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!serviceOk(service) || loaded.state === 'loading'}
            onClick={getLayers}>
            {t('app_wms_load')}
          </Button>
          <p
            role="status"
            className={
              loaded.state === 'failed'
                ? 'text-small text-destructive'
                : 'text-small text-muted-foreground'
            }>
            {status}
          </p>
        </div>
        {options.length > 0 && (
          <ChipPicker
            label={t('app_wms_layer')}
            single
            value={layer ? [layer] : []}
            onChange={(next) => setLayer(next[0] ?? null)}
            options={options}
            placeholder={t('app_wms_search_layers')}
          />
        )}
        {layer && loaded.state === 'done' && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                onGenerate({
                  tiles: tileUrl(loaded.from, layer.id, tileSize),
                  legend: legendUrl(loaded.from, layer.id),
                });
                setSaid(t('app_wms_generated', { layer: layer.label }));
              }}>
              {t('raster_url_wms_generate')}
            </Button>
            <p role="status" className="text-small text-muted-foreground">
              {said}
            </p>
          </div>
        )}
      </div>
    </details>
  );
}
