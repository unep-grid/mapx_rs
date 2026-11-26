// SPDX-License-Identifier: MIT
// Adapted from shadcn/ui (https://ui.shadcn.com), Copyright (c) 2023 shadcn; see web/public/THIRD_PARTY_NOTICES.md.
import { Tabs as TabsPrimitive } from 'radix-ui';
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn('flex flex-col gap-2', className)} {...props} />;
}

export function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        'grid w-full auto-cols-fr grid-flow-col items-stretch gap-1 p-1 text-foreground',
        className,
      )}
      {...props}
    />
  );
}

export const tabsTriggerClass = cn(
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border-b-2 border-transparent px-2 py-1.5 text-body whitespace-nowrap text-foreground transition-[background-color,box-shadow]",
  'hover:bg-surface-faded disabled:pointer-events-none disabled:opacity-50',
  // Fill plus a bottom border: the border stays visible in forced-colors mode.
  // Active tab raised on the panel (board 04); the bottom border stays in forced colors.
  'data-[state=active]:border-ring data-[state=active]:bg-background data-[state=active]:shadow-sm',
  "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  focusRing,
);

export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return <TabsPrimitive.Trigger data-slot="tabs-trigger" className={cn(tabsTriggerClass, className)} {...props} />;
}

export function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content data-slot="tabs-content" className={cn('flex-1 rounded-md', focusRing, className)} {...props} />
  );
}
