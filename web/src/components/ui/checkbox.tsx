// SPDX-License-Identifier: MIT
// Adapted from shadcn/ui (https://ui.shadcn.com), Copyright (c) 2023 shadcn; see web/public/THIRD_PARTY_NOTICES.md.
import { Check, Minus } from 'lucide-react';
import { Checkbox as CheckboxPrimitive } from 'radix-ui';
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export const checkboxClass = cn(
  'peer size-3.5 shrink-0 rounded-[3px] border border-faded bg-background transition-colors',
  'disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive',
  'data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground',
  'data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground',
  focusRing,
);

/** Checkbox; `checked="indeterminate"` shows a dash (mixed state). */
export function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(checkboxClass, className)}
      {...props}>
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="group flex items-center justify-center text-current transition-none">
        <Check aria-hidden="true" className="size-3 group-data-[state=indeterminate]:hidden" />
        <Minus
          aria-hidden="true"
          className="hidden size-3 group-data-[state=indeterminate]:block"
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
