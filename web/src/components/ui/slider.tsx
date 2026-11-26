// SPDX-License-Identifier: MIT
// Adapted from shadcn/ui (https://ui.shadcn.com), Copyright (c) 2023 shadcn; see web/public/THIRD_PARTY_NOTICES.md.
import { Slider as SliderPrimitive } from 'radix-ui';
import * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export type SliderProps = React.ComponentProps<typeof SliderPrimitive.Root> & {
  /** Accessible name of each thumb, in order (one per value). */
  thumbLabels?: string[];
};

/** Single value or range slider; one thumb per value. */
export function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  thumbLabels,
  ...props
}: SliderProps) {
  const values = React.useMemo(
    () => (Array.isArray(value) ? value : Array.isArray(defaultValue) ? defaultValue : [min]),
    [value, defaultValue, min],
  );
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
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative grow overflow-hidden rounded-full bg-muted data-[orientation=horizontal]:h-1.5 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1.5"
      >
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
          aria-label={thumbLabels?.[i]}
          className={cn(
            'block size-4 shrink-0 rounded-full border-2 border-primary bg-background shadow-sm transition-[color,box-shadow] hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
            focusRing,
          )}
        />
      ))}
    </SliderPrimitive.Root>
  );
}
