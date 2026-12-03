// SPDX-License-Identifier: GPL-3.0-or-later
// Facets with counts (views Filters panel, catalog filters): a group of
// options in as many columns as its width allows (up to three, or two for
// paired options), each a checkbox, its label and the matches it would give.
import { useId } from 'react';
import type * as React from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';

/**
 * `hideLegend`: a title is already shown (a disclosure summary); the legend still names the group.
 * `pairs`: options go two by two (a value and its opposite), so never three columns.
 */
export function FacetGroup({
  legend,
  children,
  className,
  hideLegend = false,
  pairs = false,
}: {
  legend: string;
  children: React.ReactNode;
  className?: string;
  hideLegend?: boolean;
  pairs?: boolean;
}) {
  return (
    <fieldset className="flex min-w-0 flex-col">
      <legend
        className={
          hideLegend
            ? 'sr-only'
            : 'mb-1 w-full border-b border-border pb-0.5 text-small text-muted-foreground'
        }>
        {legend}
      </legend>
      {/* Columns follow the group's width (a popover, a side panel), not the window's. */}
      <div className="@container/facets">
        <div
          className={cn(
            'grid grid-cols-1 gap-x-3 @[18rem]/facets:grid-cols-2',
            !pairs && '@[28rem]/facets:grid-cols-3',
            className,
          )}>
          {children}
        </div>
      </div>
    </fieldset>
  );
}

export function FacetOption({
  label,
  count,
  checked,
  onToggle,
  lang,
}: {
  label: string;
  count: number;
  checked: boolean;
  onToggle: () => void;
  lang?: string;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className="flex min-h-7 cursor-pointer items-center gap-2 rounded-sm px-1 text-small hover:bg-surface-contrast">
      <Checkbox id={id} checked={checked} onCheckedChange={onToggle} />
      <span className="min-w-0 flex-1 break-words" lang={lang}>
        {label}
      </span>{' '}
      <span
        className={cn('tabular-nums', count === 0 ? 'text-muted-foreground' : 'text-foreground')}>
        {count}
      </span>
    </label>
  );
}
