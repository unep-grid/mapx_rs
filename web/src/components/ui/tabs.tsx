// SPDX-License-Identifier: MIT
// Adapted from shadcn/ui (https://ui.shadcn.com), Copyright (c) 2023 shadcn; see web/public/THIRD_PARTY_NOTICES.md.
import { Tabs as TabsPrimitive } from 'radix-ui';
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn('flex flex-col gap-2', className)}
      {...props}
    />
  );
}

export function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        // MapX tabs (mx_panel.less): a faded strip; joins and separators in index.css.
        'relative grid w-full auto-cols-fr grid-flow-col items-stretch bg-surface-faded text-foreground',
        className,
      )}
      {...props}
    />
  );
}

/**
 * MapX tab (mx_panel.less): rounded top, contrast on hover; the selected one
 * raised on the panel background with the panel shadow and curved joins
 * (index.css). Forced colours drop fills and shadows: a bottom border marks it.
 */
export const tabsTriggerClass = cn(
  'relative inline-flex min-h-9 items-center justify-center gap-2.5 rounded-t-lg p-[7px] text-body whitespace-nowrap text-foreground',
  'first:rounded-ss-none last:rounded-se-none hover:z-1 hover:bg-surface-contrast disabled:pointer-events-none disabled:opacity-50',
  'data-[state=active]:z-1 data-[state=active]:bg-background data-[state=active]:shadow-sm data-[state=active]:hover:bg-background',
  // Only in forced colours: a normal border would lift the joins off the strip's edge.
  'forced-colors:data-[state=active]:border-b-2 forced-colors:data-[state=active]:border-[CanvasText]',
  "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  focusRing,
);

export function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(tabsTriggerClass, className)}
      {...props}
    />
  );
}

export function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn('flex-1 rounded-md', focusRing, className)}
      {...props}
    />
  );
}
