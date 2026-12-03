// SPDX-License-Identifier: GPL-3.0-or-later
// How the steps and values of a zartigl layer read, in the interface
// language: dates at the granularity of the time axis (in UTC, as the data),
// depths and values with their unit.

const DATE: Record<string, Intl.DateTimeFormatOptions> = {
  year: { year: 'numeric' },
  month: { month: 'short', year: 'numeric' },
  day: { day: 'numeric', month: 'short', year: 'numeric' },
  hour: { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' },
};

/** A formatter of steps at `granularity` (minutes and seconds read as hours). */
export function dateFormat(language: string, granularity: string): (ms: number) => string {
  const options = DATE[granularity] ?? DATE.hour;
  const f = new Intl.DateTimeFormat(language, { ...options, timeZone: 'UTC' });
  return (ms) => f.format(ms);
}

/** A number with sense-sized decimals: 3 significant digits, at least the units. */
export function numberFormat(language: string, unit?: string | null): (v: number) => string {
  const f = new Intl.NumberFormat(language, { maximumSignificantDigits: 4 });
  const g = new Intl.NumberFormat(language, { maximumFractionDigits: 0 });
  return (v) => {
    const text = Math.abs(v) >= 1000 ? g.format(v) : f.format(v);
    return unit ? `${text} ${unit}` : text;
  };
}

const DAY = 86_400_000;

/** A short formatter of axis ticks over `span` ms: only what changes along it. */
export function tickDateFormat(language: string, span: number): (ms: number) => string {
  const options: Intl.DateTimeFormatOptions =
    span <= 3 * DAY
      ? { day: 'numeric', hour: '2-digit', minute: '2-digit' }
      : span <= 400 * DAY
        ? { day: 'numeric', month: 'short' }
        : span <= 5 * 365 * DAY
          ? { month: 'short', year: '2-digit' }
          : { year: 'numeric' };
  const f = new Intl.DateTimeFormat(language, { ...options, timeZone: 'UTC' });
  return (ms) => f.format(ms);
}
