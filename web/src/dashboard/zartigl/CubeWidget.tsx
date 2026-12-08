// SPDX-License-Identifier: GPL-3.0-or-later
// The widget of a 4D cube view (docs/views.md, "Zartigl views"): one card
// per view, of a predictable size. The date shown sits in the card header
// and opens a calendar. The chart is the card: over time (dates across) or
// by depth (levels down), it is itself the control of the step shown and
// draws the values of a point picked on the map. Over time, the depth levels
// run down a rail at the end. A bar under it: playback (stepping always,
// playing only from a video source: a data source would read every step),
// the tools (loop, pick), the axis, and a menu with the rest.
import { useContext, useEffect, useState, useSyncExternalStore } from 'react';

import { Calendar, dayOf } from '@/components/calendar';
import { ControlBar, ControlDivider, ControlGroup } from '@/components/control-bar';
import { WidgetHeaderActions } from '@/components/dashboard';
import { DepthScale } from '@/components/depth-scale';
import { IconButton } from '@/components/icon-button';
import { playbackIcons, viewActionIcons } from '@/components/icons';
import type { LinePoint } from '@/components/line-chart';
import { ScrubChart } from '@/components/scrub-chart';
import { SegmentedControl } from '@/components/segmented-control';
import { nearestIndex } from '@/components/timeline';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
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

const DAY = 86_400_000;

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
  useEffect(() => () => stopPick(owner), [owner]);

  const time = useStep(handle, 'time', s?.time?.current ?? null);
  const depthStep = useStep(handle, 'depth', s?.depth?.current ?? null);
  const dates = s?.time?.values ?? [];
  const date = time.value ?? dates[dates.length - 1] ?? null;
  const dateIndex = date !== null && dates.length ? nearestIndex(dates, date) : 0;
  const format = dateFormat(language, s?.time?.granularity ?? 'day');
  const depth = s?.depth ?? null;
  // Levels run down from the surface, whatever the order of the axis.
  const levels = depth ? [...depth.values].sort((a, b) => Math.abs(a) - Math.abs(b)) : [];
  const level = depthStep.value ?? depth?.current ?? levels[0] ?? 0;
  const levelIndex = levels.length
    ? nearestIndex(
        levels.map((v) => Math.abs(v)),
        Math.abs(level),
      )
    : 0;
  // Depths read down from the surface, whatever the sign of the axis.
  const depthText = numberFormat(language, depth?.units ?? 'm');
  const formatDepth = (v: number) => depthText(Math.abs(v));
  // The ends of the time axis, as coarse as its span allows (years, months).
  const span = (dates[dates.length - 1] ?? 0) - (dates[0] ?? 0);
  const formatEnd = dateFormat(
    language,
    span > 730 * DAY ? 'year' : span > 60 * DAY ? 'month' : (s?.time?.granularity ?? 'day'),
  );
  const along: Along = chosen === 'depth' && depth ? 'depth' : 'time';

  const read = usePointSeries(handle, s, point, along);
  const unit = s?.legend?.type === 'gradient' ? (s.legend.unit ?? null) : null;
  const formatValue = numberFormat(language, unit);
  const place = point ? placeText(point, language) : null;
  const points = read && 'points' in read ? read.points : null;
  const series = place && points?.some((p) => Number.isFinite(p.value)) ? points : null;
  const status = statusText(s, t);
  const failed = s?.phase === 'error' || s?.phase === 'blocked' ? s.message : null;
  const readFailed = point && read && 'failed' in read ? read.failed : null;
  // What the chart says without values: what to do, or why there are none.
  const hint = picking
    ? t('app_zartigl_picking')
    : !point
      ? s?.pointQuery
        ? t('app_zartigl_pick_hint')
        : undefined
      : !read
        ? t('app_zartigl_reading')
        : 'points' in read && !series
          ? t('app_zartigl_no_values')
          : undefined;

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

  const playback = s?.playback ?? null;
  const I = playbackIcons;
  const Style = viewActionIcons.style;
  const PlayIcon = playback?.playing ? I.pause : I.play;
  const canStep = dates.length > 1;
  const chartLabel = place
    ? `${along === 'time' ? t('app_zartigl_along_time') : t('app_zartigl_along_depth')}, ${t('app_zartigl_at', { place })}`
    : undefined;

  return (
    <div className="flex min-h-0 min-w-[min(31rem,100%)] flex-1 flex-col gap-2">
      {date !== null && (
        <WidgetHeaderActions>
          <DatePicker dates={dates} value={date} text={format(date)} onChange={time.set} />
        </WidgetHeaderActions>
      )}
      {(status || failed || readFailed) && (
        <div aria-live="polite">
          {status && <p className="text-small text-muted-foreground">{status}</p>}
          {failed && (
            <p role="alert" className="text-small text-destructive">
              {failed}
            </p>
          )}
          {readFailed && (
            <p role="alert" className="text-small text-destructive">
              {t('app_zartigl_failed', { message: readFailed })}
            </p>
          )}
        </div>
      )}
      <div className="flex h-48 gap-3">
        {along === 'time' ? (
          <ScrubChart
            along="time"
            steps={dates}
            index={dateIndex}
            onIndexChange={(i) => {
              const ms = dates[i];
              if (ms !== undefined) time.set(ms);
            }}
            formatStep={format}
            formatEnd={formatEnd}
            points={series}
            formatValue={formatValue}
            label={t('app_zartigl_time')}
            chartLabel={chartLabel}
            hint={hint}
            axisName={t('app_zartigl_date')}
            valueName={t('app_zartigl_value')}
            disabled={!canStep}
          />
        ) : (
          <ScrubChart
            along="depth"
            steps={levels}
            index={levelIndex}
            onIndexChange={(i) => {
              const d = levels[i];
              if (d !== undefined) depthStep.set(d);
            }}
            formatStep={formatDepth}
            points={series}
            formatValue={formatValue}
            label={t('app_zartigl_depth_shown')}
            chartLabel={chartLabel}
            hint={hint}
            axisName={t('app_zartigl_depth')}
            valueName={t('app_zartigl_value')}
            disabled={depth?.locked}
          />
        )}
        {along === 'time' && depth && levels.length > 1 && (
          <DepthScale
            ends
            className="min-h-0 w-20 shrink-0"
            values={levels}
            index={levelIndex}
            onIndexChange={(i) => {
              const d = levels[i];
              if (d !== undefined) depthStep.set(d);
            }}
            format={formatDepth}
            label={t('app_zartigl_depth_shown')}
            disabled={depth.locked}
          />
        )}
      </div>
      <ControlBar>
        <ControlGroup label={t('app_zartigl_playback')}>
          <IconButton
            aria-label={t('app_zartigl_previous')}
            disabled={!canStep}
            onClick={() => void handle?.step(-1)}>
            <I.previous aria-hidden="true" />
          </IconButton>
          <IconButton
            aria-label={playback?.playing ? t('app_zartigl_pause') : t('app_zartigl_play')}
            disabled={!playback}
            onClick={() => (playback?.playing ? handle?.pause() : void handle?.play())}>
            <PlayIcon aria-hidden="true" />
          </IconButton>
          <IconButton
            aria-label={t('app_zartigl_next')}
            disabled={!canStep}
            onClick={() => void handle?.step(1)}>
            <I.next aria-hidden="true" />
          </IconButton>
        </ControlGroup>
        <ControlDivider />
        <ControlGroup label={t('app_zartigl_tools')}>
          <IconButton
            aria-label={t('app_zartigl_loop')}
            aria-pressed={playback?.loop ?? false}
            disabled={!playback}
            onClick={() => playback && void handle?.update({ geoVideo: { loop: !playback.loop } })}>
            <I.loop aria-hidden="true" />
          </IconButton>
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
        </ControlGroup>
        {(styleOpen || !(playback && (playback.speeds?.length ?? 0) <= 1 && !place)) && (
          <>
            <ControlDivider />
            <ControlGroup label={t('app_zartigl_more')}>
              {styleOpen && (
                <IconButton aria-label={t('btn_opt_edit_style')} onClick={styleOpen}>
                  <Style aria-hidden="true" />
                </IconButton>
              )}
              <SpeedMenu
                handle={handle}
                snapshot={s}
                place={place}
                onClosePoint={() => {
                  stopPick(owner);
                  setPoint(null);
                }}
              />
            </ControlGroup>
          </>
        )}
        {depth && (
          <div className="ms-auto">
            <SegmentedControl
              aria-label={t('app_zartigl_axis')}
              value={along}
              onValueChange={setAlong}
              options={[
                { value: 'time', label: t('app_zartigl_axis_time') },
                { value: 'depth', label: t('app_zartigl_depth') },
              ]}
            />
          </div>
        )}
      </ControlBar>
    </div>
  );
}

/** The date shown, quiet in the card header; a calendar of the dates with data. */
function DatePicker({
  dates,
  value,
  text,
  onChange,
}: {
  dates: readonly number[];
  value: number;
  text: string;
  onChange: (ms: number) => void;
}) {
  const { t, language } = useI18n();
  const [open, setOpen] = useState(false);
  const Icon = playbackIcons.calendar;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          aria-label={t('app_zartigl_date_choose', { date: text })}
          disabled={dates.length < 2}
          className="tabular-nums">
          <Icon aria-hidden="true" />
          <span aria-live="polite">{text}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto">
        <Calendar
          dates={dates}
          value={value}
          onChange={(ms) => {
            onChange(ms);
            // Another day with several steps: stay, for its times.
            const day = dayOf(ms);
            const steps = dates.filter((d) => dayOf(d) === day).length;
            if (day === dayOf(value) || steps < 2) setOpen(false);
          }}
          language={language}
          label={t('app_zartigl_calendar')}
          previousLabel={t('app_zartigl_month_previous')}
          nextLabel={t('app_zartigl_month_next')}
          timesLabel={t('app_zartigl_times')}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Playback speed menu (and closing a picked point), built on the gallery DropdownMenu. */
function SpeedMenu({
  handle,
  snapshot: s,
  place,
  onClosePoint,
}: {
  handle: ZartiglHandle | null;
  snapshot: ZartiglSnapshot | null;
  place: string | null;
  onClosePoint: () => void;
}) {
  const { t, language } = useI18n();
  const playback = s?.playback ?? null;
  const speeds = playback?.speeds ?? [];
  if (playback && speeds.length <= 1 && !place) return null;
  const speed = numberFormat(language);
  const I = playbackIcons;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton aria-label={t('app_zartigl_more')}>
          <I.more aria-hidden="true" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {playback ? (
          speeds.length > 1 && (
            <>
              <DropdownMenuLabel>{t('app_zartigl_speed')}</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={String(playback.stepsPerSecond)}
                onValueChange={(v) =>
                  void handle?.update({ geoVideo: { stepsPerSecond: Number(v) } })
                }>
                {speeds.map((sp) => (
                  <DropdownMenuRadioItem key={sp} value={String(sp)}>
                    {t('app_zartigl_speed_value', { speed: speed(sp) })}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </>
          )
        ) : (
          <DropdownMenuItem disabled className="max-w-56 whitespace-normal text-small">
            {t('app_zartigl_play_video_only')}
          </DropdownMenuItem>
        )}
        {place && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="max-w-56 truncate text-muted-foreground">
              {t('app_zartigl_at', { place })}
            </DropdownMenuLabel>
            <DropdownMenuItem onSelect={onClosePoint}>
              <I.close aria-hidden="true" />
              {t('app_zartigl_close_chart')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A step of an axis (a date or a depth) asked of the engine: the one asked
 * shows at once, until the engine shows it; the last asked wins.
 */
function useStep(handle: ZartiglHandle | null, axis: Along, shown: number | null) {
  const [asked, setAsked] = useState<number | null>(null);
  const ask = useLatest(async (v: number) => {
    await handle?.update(axis === 'time' ? { time: v } : { depth: v });
    setAsked((a) => (a === v ? null : a));
  });
  return {
    value: asked ?? shown,
    set: (v: number) => {
      setAsked(v);
      ask(v);
    },
  };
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
