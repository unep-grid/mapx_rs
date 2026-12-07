// SPDX-License-Identifier: GPL-3.0-or-later
import { cn } from '@/lib/utils';

/** A cell of the grid and the features counted in it: column, row (0: north), count. */
export type CoverageCell = readonly [col: number, row: number, count: number];

export interface CoverageThumbnailProps {
  /**
   * West, south, east, north (WGS 84) of what is drawn. West past east: the
   * extent crosses the antimeridian (drawn on both sides of the frame).
   */
  extent: readonly [number, number, number, number];
  /** The grid laid over the extent; without cells, the extent alone is drawn. */
  cols?: number;
  rows?: number;
  cells?: readonly CoverageCell[];
  /** Accessible name: what is located, and where (the figure is an image). */
  label: string;
  className?: string;
}

/** The smallest mark, in degrees: a village still shows on the world. */
const MIN = 3;
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/** A span of longitudes from `x`, `width` wide, as the parts of it inside the frame. */
function wrapped(x: number, width: number): [x: number, width: number][] {
  const start = x >= 180 ? x - 360 : x;
  const over = start + width - 180;
  return over > 0
    ? [
        [start, width - over],
        [-180, over],
      ]
    : [[start, width]];
}

/**
 * Where something is on Earth, in a thumbnail: the world as a plain frame
 * (equator and prime meridian), the extent placed in it and, with a grid,
 * the cells that hold features, darker where they are many (square-root
 * scale). A locator, not a map: no basemap, no projection but degrees.
 */
export function CoverageThumbnail({
  extent,
  cols = 1,
  rows = 1,
  cells = [],
  label,
  className,
}: CoverageThumbnailProps) {
  const west = clamp(extent[0], -180, 180);
  const east = clamp(extent[2], -180, 180);
  const south = clamp(Math.min(extent[1], extent[3]), -90, 90);
  const north = clamp(Math.max(extent[1], extent[3]), -90, 90);
  // The frame of the extent, never thinner than the smallest mark.
  const span = west > east ? east - west + 360 : east - west;
  const width = Math.max(span, MIN);
  const height = Math.max(north - south, MIN);
  const x0 =
    west > east ? west - (width - span) / 2 : clamp(west - (width - span) / 2, -180, 180 - width);
  const y0 = clamp(-(south + north) / 2 - height / 2, -90, 90 - height);
  const w = width / Math.max(1, cols);
  const h = height / Math.max(1, rows);
  const top = Math.sqrt(Math.max(1, ...cells.map((c) => c[2])));
  return (
    <svg
      role="img"
      aria-label={label}
      data-slot="coverage-thumbnail"
      viewBox="-180 -90 360 180"
      className={cn(
        'block aspect-[2/1] w-24 shrink-0 rounded-sm border border-border bg-muted text-primary forced-color-adjust-none',
        className,
      )}>
      <g stroke="var(--color-border)" strokeWidth={1}>
        <line x1={-180} x2={180} y1={0} y2={0} vectorEffect="non-scaling-stroke" />
        <line x1={0} x2={0} y1={-90} y2={90} vectorEffect="non-scaling-stroke" />
      </g>
      {cells.length === 0 ? (
        <g fill="currentColor" fillOpacity={0.35} stroke="currentColor" strokeWidth={1}>
          {wrapped(x0, width).map(([x, part]) => (
            <rect
              key={x}
              data-slot="coverage-extent"
              x={x}
              y={y0}
              width={part}
              height={height}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>
      ) : (
        <g fill="currentColor">
          {cells.flatMap(([col, row, count]) =>
            wrapped(x0 + col * w, w).map(([x, part]) => (
              <rect
                key={`${col}-${row}-${x}`}
                data-slot="coverage-cell"
                x={x}
                y={y0 + row * h}
                width={part}
                height={h}
                fillOpacity={0.3 + 0.7 * (Math.sqrt(Math.max(0, count)) / top)}
              />
            )),
          )}
        </g>
      )}
    </svg>
  );
}
