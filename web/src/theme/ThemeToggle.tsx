// SPDX-License-Identifier: GPL-3.0-or-later
import { Monitor, Moon, Sun } from 'lucide-react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import type { ThemePreference } from './controller';
import { useTheme } from './useTheme';

const options: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];

/** Segmented light / dark / system switch. */
export function ThemeToggle({ className }: { className?: string }) {
  const { preference, setPreference } = useTheme();
  return (
    <div
      role="group"
      aria-label="Colour theme"
      className={cn('inline-flex gap-0.5 rounded-lg border border-input bg-card p-0.5 shadow-xs', className)}
    >
      {options.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={preference === value}
          title={label}
          onClick={() => setPreference(value)}
          className={cn(
            'inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors',
            'hover:bg-accent hover:text-accent-foreground',
            // Fill plus a bottom border: the border stays visible in forced-colors mode.
            'aria-pressed:border-b-2 aria-pressed:border-current aria-pressed:bg-primary aria-pressed:text-primary-foreground',
            'aria-pressed:hover:bg-primary-hover aria-pressed:hover:text-primary-foreground',
            focusRing,
          )}
        >
          <Icon aria-hidden="true" className="size-4" />
          <span className="sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}
