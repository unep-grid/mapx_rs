// SPDX-License-Identifier: GPL-3.0-or-later
import { useId } from 'react';

import { cn } from '@/lib/utils';

export interface HistogramStop {
  /** A value of the counted range. */
  value: number;
  color: string;
}

export interface HistogramProps {
  /** Counts of equal bins from `min` to `max`. */
  counts: readonly number[];
  min: number;
  max: number;
  /** The colours values get, by value: bars take the colour of their values (ends clamp). */
  stops?: readonly HistogramStop[];
  /** The domain drawn, marked by two lines. */
  domain?: readonly [number, number];
  /** Accessible name: what is counted (the figure is an image). */
  label: string;
  className?: string;
}

/**
 * How the values of a band spread, painted as the map paints them: each bar
 * in the colour its values get, the ends of the domain marked. Heights on a
 * square-root scale, so thin tails stay visible next to a peak.
 */
export function Histogram({ counts, min, max, stops, domain, label, className }: HistogramProps) {
  // An id usable in url(#…) as it is.
  const id = `histogram-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const n = counts.length;
  const top = Math.sqrt(Math.max(1, ...counts));
  const x = (v: number) => ((v - min) / (max - min)) * n;
  const painted = stops && stops.length > 1 && max > min;
  return (
    <svg
      role="img"
      aria-label={label}
      data-slot="histogram"
      viewBox={`0 0 ${n} 1`}
      preserveAspectRatio="none"
      className={cn('block h-14 w-full overflow-visible forced-color-adjust-none', className)}>
      {painted && (
        <defs>
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} x2={n} y1={0} y2={0}>
            {stops.map((s, i) => (
              <stop key={i} offset={Math.min(1, Math.max(0, x(s.value) / n))} stopColor={s.color} />
            ))}
          </linearGradient>
        </defs>
      )}
      <g fill={painted ? `url(#${id})` : 'var(--color-muted-foreground)'}>
        {counts.map((c, i) => {
          const h = Math.sqrt(c) / top;
          return <rect key={i} x={i + 0.08} width={0.84} y={1 - h} height={h} />;
        })}
      </g>
      <line
        x1={0}
        x2={n}
        y1={1}
        y2={1}
        stroke="var(--color-border)"
        vectorEffect="non-scaling-stroke"
      />
      {domain?.map((v, i) => {
        const at = Math.min(n, Math.max(0, x(v)));
        return (
          <line
            key={i}
            data-slot="histogram-mark"
            x1={at}
            x2={at}
            y1={-0.08}
            y2={1}
            stroke="var(--color-foreground)"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </svg>
  );
}
