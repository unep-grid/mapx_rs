// SPDX-License-Identifier: GPL-3.0-or-later
import { Moon, TreePine, Waves } from 'lucide-react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import type { ThemeFlags } from '@/mapx-style/themes';

import { useTheme } from './useTheme';

const toggles: { flag: keyof ThemeFlags; key: MessageKey; Icon: typeof Moon }[] = [
  { flag: 'dark', key: 'btn_toggle_theme_dark', Icon: Moon },
  { flag: 'tree', key: 'btn_toggle_theme_tree', Icon: TreePine },
  { flag: 'water', key: 'btn_toggle_theme_water', Icon: Waves },
];

/**
 * The dark, vegetation and water toggles of the map controls (boards 03, 06):
 * each flips one flag of the current MapX theme. Filled = on.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggle } = useTheme();
  const { t } = useI18n();
  return (
    <div role="group" aria-label={t('app_theme')} className={cn('grid grid-cols-2 gap-[5px]', className)}>
      {toggles.map(({ flag, key, Icon }) => {
        const label = t(key);
        return (
          <button
            key={flag}
            type="button"
            aria-pressed={theme[flag]}
            title={label}
            onClick={() => toggle(flag)}
            className={cn(
              'inline-flex size-10 items-center justify-center rounded-full bg-background text-foreground shadow-sm',
              'hover:bg-accent',
              // Filled = active toggle (board 03); a border keeps it visible in forced-colors mode.
              'border border-transparent aria-pressed:border-current aria-pressed:bg-foreground aria-pressed:text-background',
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
