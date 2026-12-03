// SPDX-License-Identifier: GPL-3.0-or-later
// The time widget of a 4D cube view (docs/views.md, "Zartigl views"): the
// date shown, the playback (previous, play or pause, next, speed, loop)
// and the timeline of the steps; its editors open the style window. While a
// step is dragged the date follows the thumb; the engine is asked one step at a time (the latest wins).
import { useContext, useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { playbackIcons, viewActionIcons } from '@/components/icons';
import { nearestIndex, Timeline } from '@/components/timeline';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useI18n } from '@/i18n/context';
import { metaKey, ViewsContext } from '@/views/store';
import { can } from '@/views/view-types';

import { dateFormat, numberFormat } from '../../zartigl/format';
import type { WidgetProps } from '../widgets';
import { statusText } from './text';
import { useLatest, useZartigl } from './use-zartigl';

export default function TimeWidget({ view }: WidgetProps) {
  const { t, language } = useI18n();
  const { handle, snapshot: s } = useZartigl(view.id);
  // The step dragged to, until the engine shows it.
  const [dragged, setDragged] = useState<number | null>(null);
  const ask = useLatest(async (ms: number) => {
    await handle?.update({ time: ms });
    setDragged((d) => (d === ms ? null : d));
  });
  const time = s?.time ?? null;
  const values = time?.values ?? [];
  const current = dragged ?? time?.current ?? values[values.length - 1] ?? null;
  const format = dateFormat(language, time?.granularity ?? 'day');
  const status = statusText(s, t);
  const failed = s?.phase === 'error' || s?.phase === 'blocked' ? s.message : null;
  const playback = s?.playback ?? null;
  const I = playbackIcons;
  const PlayIcon = playback?.playing ? I.pause : I.play;
  const speeds = playback?.speeds ?? [];
  const speed = numberFormat(language);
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
  const Style = viewActionIcons.style;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-title text-foreground tabular-nums" aria-live="polite">
          {current !== null ? format(current) : '—'}
        </p>
        {status && <p className="text-small text-muted-foreground">{status}</p>}
      </div>
      {failed && (
        <p role="alert" className="text-small text-destructive">
          {failed}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <IconButton
          aria-label={t('app_zartigl_previous')}
          disabled={!time || values.length < 2}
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
          disabled={!time || values.length < 2}
          onClick={() => void handle?.step(1)}>
          <I.next aria-hidden="true" />
        </IconButton>
        {playback && speeds.length > 1 && (
          <Select
            value={String(playback.stepsPerSecond)}
            onValueChange={(v) => void handle?.update({ geoVideo: { stepsPerSecond: Number(v) } })}>
            <SelectTrigger size="sm" aria-label={t('app_zartigl_speed')} className="ms-1.5">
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
        {playback && (
          <IconButton
            aria-label={t('app_zartigl_loop')}
            aria-pressed={playback.loop}
            onClick={() => void handle?.update({ geoVideo: { loop: !playback.loop } })}>
            <I.loop aria-hidden="true" />
          </IconButton>
        )}
        {styleOpen && (
          <IconButton className="ms-auto" aria-label={t('btn_opt_edit_style')} onClick={styleOpen}>
            <Style aria-hidden="true" />
          </IconButton>
        )}
      </div>
      {values.length > 1 && (
        <Timeline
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
        />
      )}
    </div>
  );
}
