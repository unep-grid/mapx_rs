// SPDX-License-Identifier: GPL-3.0-or-later
// Facets with counts (views Filters panel, catalog filters): a group of
// options in two columns when there is room, each a checkbox, its label and
// the matches it would give.
import { useId } from 'react';
import type * as React from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';

/** `hideLegend`: a title is already shown (a disclosure summary); the legend still names the group. */
export function FacetGroup({
  legend,
  children,
  className,
  hideLegend = false,
}: {
  legend: string;
  children: React.ReactNode;
  className?: string;
  hideLegend?: boolean;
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
      <div className={cn('grid grid-cols-1 gap-x-4 min-[22rem]:grid-cols-2', className)}>
        {children}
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
      className="flex min-h-8 cursor-pointer items-center gap-2 rounded-sm px-1 text-body hover:bg-surface-contrast">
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
