// SPDX-License-Identifier: MIT
// Adapted from shadcn/ui (https://ui.shadcn.com), Copyright (c) 2023 shadcn; see web/public/THIRD_PARTY_NOTICES.md.
import { Switch as SwitchPrimitive } from 'radix-ui';
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export const switchClass = cn(
  'peer inline-flex h-5 w-9 shrink-0 items-center rounded-full border-2 border-transparent shadow-xs transition-all',
  'data-[state=unchecked]:bg-input data-[state=checked]:bg-primary',
  // Forced colors drop the fills: the track keeps a system-colour border.
  'forced-colors:border-[ButtonText]',
  'disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive',
  focusRing,
);

/** The moving thumb inside the track. */
export const switchThumbClass =
  'pointer-events-none block size-4 rounded-full bg-background shadow-xs ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0 rtl:data-[state=checked]:-translate-x-4 forced-colors:forced-color-adjust-none forced-colors:bg-[ButtonText]';

/** On / off switch (`role="switch"`). The track carries the state; the thumb moves. */
export function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root data-slot="switch" className={cn(switchClass, className)} {...props}>
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={switchThumbClass}
      />
    </SwitchPrimitive.Root>
  );
}
