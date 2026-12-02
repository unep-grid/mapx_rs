// SPDX-License-Identifier: GPL-3.0-or-later
import { cn } from '@/lib/utils';

export interface RampLegendProps {
  /** CSS background of the ramp, low values at the start (a `linear-gradient`). */
  gradient: string;
  /** Labels of the ends, as shown (formatted by the caller). */
  low: string;
  high: string;
  /** Said with the ramp to screen readers (the ramp itself is decorative). */
  label: string;
  /** A note under the ramp (log scale…). */
  note?: string;
  className?: string;
}

/**
 * The legend of a continuous raster: its colour ramp over the domain, the
 * values at its ends. Transparent ends show over a checkerboard.
 */
export function RampLegend({ gradient, low, high, label, note, className }: RampLegendProps) {
  return (
    <figure data-slot="ramp-legend" className={cn('flex flex-col gap-1 pt-1', className)}>
      <span
        aria-hidden="true"
        className="h-3 w-full overflow-hidden rounded-[3px] border border-border forced-color-adjust-none"
        style={{
          backgroundImage: `${gradient}, repeating-conic-gradient(var(--color-muted) 0 25%, transparent 0 50%)`,
          backgroundSize: '100% 100%, 8px 8px',
        }}
      />
      <figcaption className="flex justify-between gap-2 text-meta text-muted-foreground tabular-nums">
        <span className="sr-only">{label}: </span>
        <span>{low}</span>
        {note && <span>{note}</span>}
        <span>{high}</span>
      </figcaption>
    </figure>
  );
}
