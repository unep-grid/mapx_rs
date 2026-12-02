// SPDX-License-Identifier: GPL-3.0-or-later
import { ToggleGroup } from 'radix-ui';
import type { LucideIcon } from 'lucide-react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  /** Accessible name of the group. */
  'aria-label': string;
  /** Fill the width, segments of equal size. */
  stretch?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * One choice among two to five, shown at once (mode, method, kind): a muted
 * track, the chosen segment raised on the surface. Radix toggle group in
 * single mode; always one chosen (a click on the chosen one keeps it).
 */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  stretch = false,
  disabled,
  className,
  'aria-label': label,
}: SegmentedControlProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      data-slot="segmented-control"
      aria-label={label}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        // Radix clears the value when the chosen one is pressed again: keep it.
        const option = options.find((o) => o.value === next);
        if (option) onValueChange(option.value);
      }}
      className={cn(
        'inline-flex h-8 items-center gap-0.5 rounded-sm bg-surface-faded p-0.5',
        stretch && 'flex w-full',
        disabled && 'opacity-50',
        className,
      )}>
      {options.map(({ value: v, label: text, icon: Icon }) => (
        <ToggleGroup.Item
          key={v}
          value={v}
          className={cn(
            'inline-flex h-full min-w-0 items-center justify-center gap-1.5 rounded-[3px] px-2.5 text-control whitespace-nowrap text-muted-foreground transition-colors',
            'hover:text-foreground disabled:pointer-events-none',
            'data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs',
            // Forced colours: the chosen segment keeps a border.
            'forced-colors:data-[state=on]:border forced-colors:data-[state=on]:border-[Highlight]',
            stretch && 'flex-1',
            focusRing,
          )}>
          {Icon && <Icon aria-hidden="true" className="size-3.5 shrink-0" />}
          <span className="truncate">{text}</span>
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
