// SPDX-License-Identifier: GPL-3.0-or-later
// The widget of a 4D cube view (docs/views.md, "Zartigl views"): one card
// per view, of a predictable size. The date shown and its playback on top,
// then the timeline; a point picked on the map draws its values over the
// same steps (the timeline is the chart's axis), or by depth. The depth
// levels, when the layer has them, run down a rail at the end. Compact
// until a point is picked; closing the chart makes it compact again.
import { X } from 'lucide-react';
import { useContext, useEffect, useState, useSyncExternalStore } from 'react';

import { DepthScale } from '@/components/depth-scale';
import { IconButton } from '@/components/icon-button';
import { playbackIcons, viewActionIcons } from '@/components/icons';
import { LineChart, type LinePoint } from '@/components/line-chart';
import { SegmentedControl } from '@/components/segmented-control';
import { TimeChart } from '@/components/time-chart';
import { nearestIndex } from '@/components/timeline';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useI18n } from '@/i18n/context';
import { useMap } from '@/map/context';
import { mapPick, type PickedPoint, startPick, stopPick } from '@/map/pick';
import { metaKey, ViewsContext } from '@/views/store';
import { can } from '@/views/view-types';

import type { ZartiglHandle, ZartiglSnapshot } from '../../zartigl/runtime';
import { dateFormat, numberFormat } from '../../zartigl/format';
import type { WidgetProps } from '../widgets';
import { placeText, statusText, valueOf } from './text';
import { useLatest, useZartigl } from './use-zartigl';

type Along = 'time' | 'depth';

/** What was read for a request (its key), or why it failed. */
type Read = { key: string; points: LinePoint[] } | { key: string; failed: string };

export default function CubeWidget({ view }: WidgetProps) {
  const { t, language } = useI18n();
  const map = useMap();
  const { handle, snapshot: s } = useZartigl(view.id);
  const owner = `zartigl:${view.id}`;
  const picking = useSyncExternalStore(mapPick.subscribe, mapPick.getSnapshot) === owner;
  const [point, setPoint] = useState<PickedPoint | null>(null);
  const [chosen, setAlong] = useState<Along>('time');
  // The step dragged to, until the engine shows it.
  const [dragged, setDragged] = useState<number | null>(null);
  const ask = useLatest(async (ms: number) => {
    await handle?.update({ time: ms });
    setDragged((d) => (d === ms ? null : d));
  });
  useEffect(() => () => stopPick(owner), [owner]);

  const time = s?.time ?? null;
  const values = time?.values ?? [];
  const current = dragged ?? time?.current ?? values[values.length - 1] ?? null;
  const format = dateFormat(language, time?.granularity ?? 'day');
  const status = statusText(s, t);
  const failed = s?.phase === 'error' || s?.phase === 'blocked' ? s.message : null;
  const along: Along = chosen === 'depth' && s?.depth ? 'depth' : 'time';
  const read = usePointSeries(handle, s, point, along);
  const unit = s?.legend?.type === 'gradient' ? (s.legend.unit ?? null) : null;
  const formatValue = numberFormat(language, unit);
  const place = point ? placeText(point, language) : null;
  const points = read && 'points' in read ? read.points : null;
  const series = point && place && points?.some((p) => Number.isFinite(p.value)) ? points : null;
  const seriesLabel = place
    ? `${along === 'time' ? t('app_zartigl_along_time') : t('app_zartigl_along_depth')}, ${t('app_zartigl_at', { place })}`
    : '';

  // Its editors open the style window from here too (as from the card).
  const views = useContext(ViewsContext);
  const project = views?.project ?? null;
  const styleOpen =
    views &&
    project &&
    view.editable &&
    view.projectId === project &&
    !view.local &&
    !view.temporary &&
    can(view, 'editStyle')
      ? () => views.styleEditors.open(metaKey(project, view.id))
      : null;
  const I = playbackIcons;
  const Style = viewActionIcons.style;

  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-title text-foreground tabular-nums" aria-live="polite">
            {current !== null ? format(current) : '—'}
          </p>
          {status && <p className="text-small text-muted-foreground">{status}</p>}
          <div className="ms-auto flex items-center gap-1">
            {s?.pointQuery && (
              <IconButton
                aria-label={t('app_zartigl_pick')}
                aria-pressed={picking}
                disabled={!map}
                onClick={() =>
                  picking || !map ? stopPick(owner) : startPick(map, owner, (p) => setPoint(p))
                }>
                <I.pick aria-hidden="true" />
              </IconButton>
            )}
            {styleOpen && (
              <IconButton aria-label={t('btn_opt_edit_style')} onClick={styleOpen}>
                <Style aria-hidden="true" />
              </IconButton>
            )}
          </div>
        </div>
        {failed && (
          <p role="alert" className="text-small text-destructive">
            {failed}
          </p>
        )}
        <Transport handle={handle} snapshot={s} canStep={values.length > 1} />
        {picking && (
          <p role="status" className="text-small text-muted-foreground">
            {t('app_zartigl_picking')}
          </p>
        )}
        {point && place && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-small text-foreground">
              {t('app_zartigl_at', { place })}
            </p>
            {s?.depth && (
              <SegmentedControl
                aria-label={t('app_zartigl_series')}
                value={along}
                onValueChange={setAlong}
                options={[
                  { value: 'time', label: t('app_zartigl_along_time') },
                  { value: 'depth', label: t('app_zartigl_along_depth') },
                ]}
              />
            )}
            <IconButton
              aria-label={t('app_zartigl_close_chart')}
              onClick={() => {
                stopPick(owner);
                setPoint(null);
              }}>
              <X aria-hidden="true" />
            </IconButton>
          </div>
        )}
        {point && (
          <div aria-live="polite" className="contents">
            {!read ? (
              <p className="text-small text-muted-foreground">{t('app_zartigl_reading')}</p>
            ) : 'failed' in read ? (
              <p role="alert" className="text-small text-destructive">
                {t('app_zartigl_failed', { message: read.failed })}
              </p>
            ) : !series ? (
              <p className="text-small text-muted-foreground">{t('app_zartigl_no_values')}</p>
            ) : null}
          </div>
        )}
        {series && along === 'depth' && (
          <LineChart
            className="min-h-44"
            points={series}
            along="depth"
            mark={s?.depth?.current ?? null}
            formatAxis={numberFormat(language, s?.depth?.units ?? 'm')}
            formatValue={formatValue}
            label={seriesLabel}
            axisName={t('app_zartigl_depth')}
            valueName={t('app_zartigl_value')}
          />
        )}
        {values.length > 1 && (
          <TimeChart
            values={values}
            index={current !== null ? nearestIndex(values, current) : values.length - 1}
            onIndexChange={(i) => {
              const ms = values[i];
              if (ms === undefined) return;
              setDragged(ms);
              ask(ms);
            }}
            format={format}
            label={t('app_zartigl_time')}
            series={
              series && along === 'time'
                ? {
                    points: series,
                    formatValue,
                    label: seriesLabel,
                    axisName: t('app_zartigl_date'),
                    valueName: t('app_zartigl_value'),
                  }
                : null
            }
          />
        )}
      </div>
      <DepthRail handle={handle} snapshot={s} />
    </div>
  );
}

/** Previous, play or pause, next; then speed and loop when the source plays. */
function Transport({
  handle,
  snapshot: s,
  canStep,
}: {
  handle: ZartiglHandle | null;
  snapshot: ZartiglSnapshot | null;
  canStep: boolean;
}) {
  const { t, language } = useI18n();
  const playback = s?.playback ?? null;
  const I = playbackIcons;
  const PlayIcon = playback?.playing ? I.pause : I.play;
  const speeds = playback?.speeds ?? [];
  const speed = numberFormat(language);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div role="group" aria-label={t('app_zartigl_playback')} className="flex items-center gap-1">
        <IconButton
          aria-label={t('app_zartigl_previous')}
          disabled={!canStep}
          onClick={() => void handle?.step(-1)}>
          <I.previous aria-hidden="true" />
        </IconButton>
        {playback && (
          <IconButton
            aria-label={playback.playing ? t('app_zartigl_pause') : t('app_zartigl_play')}
            onClick={() => (playback.playing ? handle?.pause() : void handle?.play())}>
            <PlayIcon aria-hidden="true" />
          </IconButton>
        )}
        <IconButton
          aria-label={t('app_zartigl_next')}
          disabled={!canStep}
          onClick={() => void handle?.step(1)}>
          <I.next aria-hidden="true" />
        </IconButton>
      </div>
      {playback && (
        <div className="flex items-center gap-1">
          {speeds.length > 1 && (
            <Select
              value={String(playback.stepsPerSecond)}
              onValueChange={(v) =>
                void handle?.update({ geoVideo: { stepsPerSecond: Number(v) } })
              }>
              <SelectTrigger size="sm" aria-label={t('app_zartigl_speed')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {speeds.map((sp) => (
                  <SelectItem key={sp} value={String(sp)}>
                    {t('app_zartigl_speed_value', { speed: speed(sp) })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <IconButton
            aria-label={t('app_zartigl_loop')}
            aria-pressed={playback.loop}
            onClick={() => void handle?.update({ geoVideo: { loop: !playback.loop } })}>
            <I.loop aria-hidden="true" />
          </IconButton>
        </div>
      )}
    </div>
  );
}

/** The depth levels down a rail, the level shown on top; none without levels. */
function DepthRail({
  handle,
  snapshot: s,
}: {
  handle: ZartiglHandle | null;
  snapshot: ZartiglSnapshot | null;
}) {
  const { t, language } = useI18n();
  const [dragged, setDragged] = useState<number | null>(null);
  const ask = useLatest(async (depth: number) => {
    await handle?.update({ depth });
    setDragged((d) => (d === depth ? null : d));
  });
  const depth = s?.depth ?? null;
  if (!depth) return null;
  // The rail runs down from the surface, whatever the order of the axis.
  const levels = [...depth.values].sort((a, b) => Math.abs(a) - Math.abs(b));
  const current = dragged ?? depth.current ?? levels[0] ?? 0;
  const format = numberFormat(language, depth.units);
  return (
    <div className="flex w-28 shrink-0 flex-col gap-2 border-s border-border ps-4">
      <p className="text-body text-foreground tabular-nums" aria-live="polite">
        {format(current)}
      </p>
      <DepthScale
        className="min-h-24 flex-1"
        values={levels}
        index={nearestIndex(
          levels.map((v) => Math.abs(v)),
          Math.abs(current),
        )}
        onIndexChange={(i) => {
          const d = levels[i];
          if (d === undefined) return;
          setDragged(d);
          ask(d);
        }}
        format={format}
        label={t('app_zartigl_depth_shown')}
        disabled={depth.locked}
      />
    </div>
  );
}

/**
 * The values of a picked point along an axis, read again when the other axis
 * moves (by depth: not while playing); the last ones stay meanwhile.
 */
function usePointSeries(
  handle: ZartiglHandle | null,
  s: ZartiglSnapshot | null,
  point: PickedPoint | null,
  along: Along,
): Read | null {
  const [read, setRead] = useState<Read | null>(null);
  const playing = s?.playback?.playing ?? false;
  const depthNow = s?.depth?.current ?? null;
  const timeNow = s?.time?.current ?? null;
  const other = along === 'time' ? depthNow : playing ? null : timeNow;
  const series = point ? `${point.lng},${point.lat},${along}` : null;
  const key = series ? `${series}|${other}` : null;
  useEffect(() => {
    if (!point || !handle || !key) return;
    let live = true;
    const asked =
      along === 'time'
        ? handle.timeSeries(point.lng, point.lat)
        : handle.depthProfile(point.lng, point.lat);
    asked.then(
      (r) => {
        if (!live) return;
        const points = (r?.points ?? [])
          .map((p) => ({ axis: p.axisValue, value: valueOf(p.values) }))
          .sort((a, b) => a.axis - b.axis);
        setRead({ key, points });
      },
      (e: unknown) => {
        if (live) setRead({ key, failed: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      live = false;
    };
    // `key` holds the point, the axis and the other axis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, key]);
  return read && series && read.key.startsWith(`${series}|`) ? read : null;
}
