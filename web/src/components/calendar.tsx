// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Calendar: a month of days, in UTC (the time of the data), where only the
 * days that have a step can be chosen. A day with several steps (hourly
 * data) lists its times under the month. Arrow keys move a day or a week,
 * Page Up / Page Down a month, Home / End to the first or last step; Enter
 * or Space chooses. Weeks start on Monday.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

import { IconButton } from './icon-button';
import { Button } from './ui/button';

const DAY = 86_400_000;

/** The UTC day of a time, as ms at midnight. */
export const dayOf = (ms: number) => Math.floor(ms / DAY) * DAY;
/** The first day of the UTC month of a time. */
const monthOf = (ms: number) => {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};
const addMonths = (month: number, n: number) => {
  const d = new Date(month);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1);
};

/** The weeks of a month (Monday first), each day as ms, null outside the month. */
export function monthGrid(month: number): (number | null)[][] {
  const d = new Date(month);
  const days = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const lead = (d.getUTCDay() + 6) % 7;
  const cells = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, i) => month + i * DAY),
  ];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

export interface CalendarProps {
  /** The steps that can be chosen (ms), ascending. */
  dates: readonly number[];
  /** The step chosen. */
  value: number;
  onChange: (ms: number) => void;
  /** Interface language (month and day names). */
  language: string;
  /** Accessible name of the month grid. */
  label: string;
  /** Names of the month buttons. */
  previousLabel: string;
  nextLabel: string;
  /** Name of the list of times of a day. */
  timesLabel: string;
}

export function Calendar({
  dates,
  value,
  onChange,
  language,
  label,
  previousLabel,
  nextLabel,
  timesLabel,
}: CalendarProps) {
  // The steps of each day.
  const byDay = useMemo(() => {
    const m = new Map<number, number[]>();
    for (const ms of dates) {
      const day = dayOf(ms);
      m.set(day, [...(m.get(day) ?? []), ms]);
    }
    return m;
  }, [dates]);
  const first = dates[0] ?? value;
  const last = dates[dates.length - 1] ?? value;
  const [month, setMonth] = useState(() => monthOf(value));
  const [focus, setFocus] = useState(() => dayOf(value));
  const grid = useRef<HTMLTableElement>(null);
  const f = useMemo(() => {
    const opt = (o: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(language, { ...o, timeZone: 'UTC' });
    return {
      month: opt({ month: 'long', year: 'numeric' }),
      weekday: opt({ weekday: 'narrow' }),
      weekdayLong: opt({ weekday: 'long' }),
      day: opt({ day: 'numeric' }),
      full: opt({ day: 'numeric', month: 'long', year: 'numeric' }),
      time: opt({ hour: '2-digit', minute: '2-digit' }),
    };
  }, [language]);
  const weeks = monthGrid(month);
  const chosenDay = dayOf(value);
  const times = byDay.get(chosenDay) ?? [];

  /** Moves the focus to a day, the month following it. */
  const moveTo = (day: number) => {
    setFocus(day);
    setMonth(monthOf(day));
    requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)?.focus(),
    );
  };
  /** Shows another month, the focus on its first day with data (or its first day). */
  const showMonth = (m: number) => {
    const next = addMonths(m, 1);
    const days = [...byDay.keys()].filter((d) => d >= m && d < next);
    setMonth(m);
    setFocus(days.length ? Math.min(...days) : m);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const moves: Record<string, number> = {
      ArrowLeft: -DAY,
      ArrowRight: DAY,
      ArrowUp: -7 * DAY,
      ArrowDown: 7 * DAY,
    };
    let next: number | null = null;
    if (e.key in moves) next = focus + (moves[e.key] ?? 0);
    else if (e.key === 'PageUp' || e.key === 'PageDown') {
      const d = new Date(focus);
      const target = addMonths(monthOf(focus), e.key === 'PageUp' ? -1 : 1);
      const t = new Date(target);
      const len = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
      next = target + (Math.min(d.getUTCDate(), len) - 1) * DAY;
    } else if (e.key === 'Home') next = dayOf(first);
    else if (e.key === 'End') next = dayOf(last);
    if (next === null) return;
    e.preventDefault();
    moveTo(Math.min(dayOf(last), Math.max(dayOf(first), next)));
  };

  return (
    <div data-slot="calendar" className="flex w-64 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <IconButton
          aria-label={previousLabel}
          disabled={month <= monthOf(first)}
          onClick={() => showMonth(addMonths(month, -1))}>
          <ChevronLeft aria-hidden="true" />
        </IconButton>
        <p className="text-body text-foreground" aria-live="polite">
          {f.month.format(month)}
        </p>
        <IconButton
          aria-label={nextLabel}
          disabled={month >= monthOf(last)}
          onClick={() => showMonth(addMonths(month, 1))}>
          <ChevronRight aria-hidden="true" />
        </IconButton>
      </div>
      <table
        ref={grid}
        role="grid"
        aria-label={label}
        className="w-full table-fixed"
        onKeyDown={onKeyDown}>
        <thead>
          <tr>
            {(weeks[0] ?? []).map((_, i) => {
              // A Monday-first week: 2024-01-01 was a Monday.
              const ms = Date.UTC(2024, 0, 1 + i);
              return (
                <th
                  key={i}
                  scope="col"
                  abbr={f.weekdayLong.format(ms)}
                  className="pb-1 text-meta font-normal text-muted-foreground">
                  {f.weekday.format(ms)}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, w) => (
            <tr key={w}>
              {week.map((day, i) => {
                if (day === null) return <td key={i} />;
                const steps = byDay.get(day);
                const chosen = day === chosenDay;
                return (
                  <td key={i} className="p-0.5 text-center">
                    <button
                      type="button"
                      data-day={day}
                      tabIndex={day === focus ? 0 : -1}
                      aria-label={f.full.format(day)}
                      aria-pressed={chosen}
                      aria-disabled={!steps}
                      onClick={() => {
                        setFocus(day);
                        if (steps?.[0] !== undefined) onChange(steps[0]);
                      }}
                      className={cn(
                        'size-8 rounded-full text-small tabular-nums outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring',
                        steps
                          ? 'text-foreground hover:bg-accent'
                          : 'cursor-default text-muted-foreground opacity-50',
                        chosen && 'bg-primary text-primary-foreground hover:bg-primary',
                      )}>
                      {f.day.format(day)}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {times.length > 1 && (
        <div
          role="group"
          aria-label={timesLabel}
          className="flex flex-wrap gap-1 border-t border-border pt-2">
          {times.map((ms) => (
            <Button
              key={ms}
              size="default"
              variant={ms === value ? 'primary' : 'default'}
              aria-pressed={ms === value}
              onClick={() => onChange(ms)}>
              {f.time.format(ms)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
