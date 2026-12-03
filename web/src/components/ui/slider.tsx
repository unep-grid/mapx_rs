// SPDX-License-Identifier: MIT
// Adapted from shadcn/ui (https://ui.shadcn.com), Copyright (c) 2023 shadcn; see web/public/THIRD_PARTY_NOTICES.md.
import { Slider as SliderPrimitive } from 'radix-ui';
import * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export type SliderProps = React.ComponentProps<typeof SliderPrimitive.Root> & {
  /** Accessible name of each thumb, in order; required for a range (one per value). */
  thumbLabels?: string[];
  /** What a thumb's value reads as (aria-valuetext): a date, a depth with its unit. */
  valueText?: (value: number) => string;
};

/**
 * Single value or range slider; one thumb per value. The focusable thumbs
 * (`role="slider"`) carry the name: `aria-label` or `aria-labelledby` given to
 * a single-value slider moves to its thumb; a range names each thumb with
 * `thumbLabels`.
 */
export function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  thumbLabels,
  valueText,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledby,
  ...props
}: SliderProps) {
  const values = React.useMemo(
    () => (Array.isArray(value) ? value : Array.isArray(defaultValue) ? defaultValue : [min]),
    [value, defaultValue, min],
  );
  if (values.length > 1 && (thumbLabels?.length ?? 0) < values.length) {
    throw new Error(`Slider: a range needs thumbLabels, one per thumb (${values.length})`);
  }
  const single = values.length === 1;
  const thumbName = (i: number) =>
    thumbLabels?.[i]
      ? { 'aria-label': thumbLabels[i] }
      : single
        ? { 'aria-label': ariaLabel, 'aria-labelledby': ariaLabelledby }
        : {};
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      className={cn(
        'relative flex w-full touch-none items-center select-none data-[disabled]:opacity-50 data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-44 data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col',
        className,
      )}
      {...props}>
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative grow overflow-hidden rounded-full bg-muted data-[orientation=horizontal]:h-1.5 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1.5">
        <SliderPrimitive.Range
          data-slot="slider-range"
          className="absolute bg-primary data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full"
        />
      </SliderPrimitive.Track>
      {values.map((_, i) => (
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          // Thumbs are positional: their order is the identity.
          key={i}
          {...thumbName(i)}
          aria-valuetext={valueText && values[i] !== undefined ? valueText(values[i]) : undefined}
          className={cn(
            'block size-4 shrink-0 rounded-full border-2 border-primary bg-background shadow-sm transition-[color,box-shadow] hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
            focusRing,
          )}
        />
      ))}
    </SliderPrimitive.Root>
  );
}
