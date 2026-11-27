// SPDX-License-Identifier: MIT
// Adapted from shadcn/ui (https://ui.shadcn.com), Copyright (c) 2023 shadcn; see web/public/THIRD_PARTY_NOTICES.md.
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export const inputClass = cn(
  // MapX field (mx_base.css): 1 px border, radius 5, text inset 15.
  'flex h-9 w-full min-w-0 rounded-[5px] border border-input bg-background py-1 ps-[15px] pe-1 text-body transition-colors focus-visible:border-ring',
  'selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground',
  'file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-small file:text-foreground',
  'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
  'aria-invalid:border-destructive aria-invalid:focus-visible:outline-destructive',
  focusRing,
);

export function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return <input type={type} data-slot="input" className={cn(inputClass, className)} {...props} />;
}
