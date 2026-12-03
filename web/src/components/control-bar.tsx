// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Control bar: the controls of a widget or a player along one line under a
 * rule, in groups (playback, tools, a mode, a menu) parted by thin vertical
 * rules. Each group is named for assistive technology; the rules are
 * decorative. The last group may be pushed to the end (a menu). Its icon
 * buttons have no border (BareIconButtons): many, side by side, the rules
 * already part them.
 */
import type * as React from 'react';

import { cn } from '@/lib/utils';

import { BareIconButtons } from './icon-button';

export function ControlBar({ className, children, ...props }: React.ComponentProps<'div'>) {
  return (
    <BareIconButtons value>
      <div
        data-slot="control-bar"
        className={cn(
          'flex flex-wrap items-center gap-x-1 gap-y-2 border-t border-border pt-2.5',
          className,
        )}
        {...props}>
        {children}
      </div>
    </BareIconButtons>
  );
}

export function ControlGroup({
  label,
  end,
  className,
  children,
}: {
  /** What the group does (e.g. Playback). */
  label: string;
  /** Pushed to the end of the bar (a menu). */
  end?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-slot="control-group"
      className={cn('flex items-center gap-0.5', end && 'ms-auto', className)}>
      {children}
    </div>
  );
}

/** A thin vertical rule between two groups. */
export function ControlDivider() {
  return (
    <span aria-hidden="true" data-slot="control-divider" className="mx-0.5 h-5 w-px bg-border" />
  );
}
