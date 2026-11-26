// SPDX-License-Identifier: GPL-3.0-or-later
import { Monitor, Moon, Sun } from 'lucide-react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';

import type { ThemePreference } from './controller';
import { useTheme } from './useTheme';

const options: { value: ThemePreference; key: MessageKey; Icon: typeof Sun }[] = [
  { value: 'system', key: 'app_theme_system', Icon: Monitor },
  { value: 'light', key: 'app_theme_light', Icon: Sun },
  { value: 'dark', key: 'mx_theme_manager_dark', Icon: Moon },
];

/** Segmented light / dark / system switch. */
export function ThemeToggle({ className }: { className?: string }) {
  const { preference, setPreference } = useTheme();
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t('app_theme')}
      className={cn('inline-flex gap-0.5 rounded-lg border border-input bg-card p-0.5 shadow-xs', className)}
    >
      {options.map(({ value, key, Icon }) => {
        const label = t(key);
        return (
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
        );
      })}
    </div>
  );
}
