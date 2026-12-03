// SPDX-License-Identifier: GPL-3.0-or-later
// The series widget of a 4D cube view: the values of a point picked on the
// map, over time or by depth, the step shown marked on the chart. The point
// is read again when the depth (over time) or the date (by depth, not while
// playing) changes.
import { useEffect, useState, useSyncExternalStore } from 'react';

import { IconButton } from '@/components/icon-button';
import { playbackIcons } from '@/components/icons';
import { LineChart, type LinePoint } from '@/components/line-chart';
import { SegmentedControl } from '@/components/segmented-control';
import { useI18n } from '@/i18n/context';
import { useMap } from '@/map/context';
import { mapPick, type PickedPoint, startPick, stopPick } from '@/map/pick';

import { dateFormat, numberFormat, tickDateFormat } from '../../zartigl/format';
import type { WidgetProps } from '../widgets';
import { placeText, valueOf } from './text';
import { useZartigl } from './use-zartigl';

type Along = 'time' | 'depth';

/** What was read for a request (its key), or why it failed. */
type Read = { key: string; points: LinePoint[] } | { key: string; failed: string };

export default function SeriesWidget({ view }: WidgetProps) {
  const { t, language } = useI18n();
  const map = useMap();
  const { handle, snapshot: s } = useZartigl(view.id);
  const owner = `zartigl-series:${view.id}`;
  const picking = useSyncExternalStore(mapPick.subscribe, mapPick.getSnapshot) === owner;
  const [point, setPoint] = useState<PickedPoint | null>(null);
  const [chosen, setAlong] = useState<Along>('time');
  const [read, setRead] = useState<Read | null>(null);
  const along: Along = chosen === 'depth' && s?.depth ? 'depth' : 'time';
  const playing = s?.playback?.playing ?? false;
  // What the series depends on besides the point: the other axis.
  const depthNow = s?.depth?.current ?? null;
  const timeNow = s?.time?.current ?? null;
  const other = along === 'time' ? depthNow : playing ? null : timeNow;
  // The series asked: a point and an axis; read again when the other axis moves.
  const series = point ? `${point.lng},${point.lat},${along}` : null;
  const key = series ? `${series}|${other}` : null;

  useEffect(() => () => stopPick(owner), [owner]);

  useEffect(() => {
    if (!point || !handle || !key) return;
    let live = true;
    const ask =
      along === 'time'
        ? handle.timeSeries(point.lng, point.lat)
        : handle.depthProfile(point.lng, point.lat);
    ask.then(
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

  const unit = s?.legend?.type === 'gradient' ? (s.legend.unit ?? null) : null;
  const formatValue = numberFormat(language, unit);
  const formatAxis =
    along === 'time'
      ? dateFormat(language, s?.time?.granularity ?? 'day')
      : numberFormat(language, s?.depth?.units ?? 'm');
  const Pick = playbackIcons.pick;
  const place = point ? placeText(point, language) : null;
  // The last series read for this point and axis stays while the other axis moves.
  const shown = read && series && read.key.startsWith(`${series}|`) ? read : null;
  const points = shown && 'points' in shown ? shown.points : null;
  const failed = shown && 'failed' in shown ? shown.failed : null;
  const hasValues = points?.some((p) => Number.isFinite(p.value)) ?? false;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-2">
        {s?.depth ? (
          <SegmentedControl
            aria-label={t('app_zartigl_series')}
            value={along}
            onValueChange={setAlong}
            options={[
              { value: 'time', label: t('app_zartigl_along_time') },
              { value: 'depth', label: t('app_zartigl_along_depth') },
            ]}
          />
        ) : (
          <p className="text-small text-muted-foreground">{t('app_zartigl_along_time')}</p>
        )}
        <IconButton
          className="ms-auto"
          aria-label={t('app_zartigl_pick')}
          aria-pressed={picking}
          disabled={!map}
          onClick={() =>
            picking || !map ? stopPick(owner) : startPick(map, owner, (p) => setPoint(p))
          }>
          <Pick aria-hidden="true" />
        </IconButton>
      </div>
      {place && (
        <p className="truncate text-small text-foreground">{t('app_zartigl_at', { place })}</p>
      )}
      <div className="flex min-h-0 flex-1 flex-col" aria-live="polite">
        {picking ? (
          <p className="m-auto text-small text-muted-foreground">{t('app_zartigl_picking')}</p>
        ) : !point ? (
          <p className="m-auto max-w-60 text-center text-small text-muted-foreground">
            {along === 'time' ? t('app_zartigl_pick_hint_time') : t('app_zartigl_pick_hint_depth')}
          </p>
        ) : !shown ? (
          <p className="m-auto text-small text-muted-foreground">{t('app_zartigl_reading')}</p>
        ) : failed ? (
          <p role="alert" className="m-auto text-small text-destructive">
            {t('app_zartigl_failed', { message: failed })}
          </p>
        ) : points && hasValues && place ? (
          <LineChart
            points={points}
            along={along}
            mark={along === 'time' ? timeNow : depthNow}
            formatAxis={formatAxis}
            formatTick={
              along === 'time'
                ? tickDateFormat(language, (points.at(-1)?.axis ?? 0) - (points[0]?.axis ?? 0))
                : formatAxis
            }
            formatValue={formatValue}
            label={`${along === 'time' ? t('app_zartigl_along_time') : t('app_zartigl_along_depth')}, ${t('app_zartigl_at', { place })}`}
            axisName={along === 'time' ? t('app_zartigl_date') : t('app_zartigl_depth')}
            valueName={t('app_zartigl_value')}
          />
        ) : (
          <p className="m-auto text-small text-muted-foreground">{t('app_zartigl_no_values')}</p>
        )}
      </div>
    </div>
  );
}
