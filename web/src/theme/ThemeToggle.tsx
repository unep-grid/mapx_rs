// SPDX-License-Identifier: GPL-3.0-or-later
import { ControlGroup, MapControlButton } from '@/components/map-control';
import { controlIcons } from '@/components/icons';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import type { ThemeFlags } from '@/mapx-style/themes';

import { useTheme } from './useTheme';

const toggles: { flag: keyof ThemeFlags; key: MessageKey; icon: keyof typeof controlIcons }[] = [
  { flag: 'dark', key: 'btn_toggle_theme_dark', icon: 'dark' },
  { flag: 'tree', key: 'btn_toggle_theme_tree', icon: 'vegetation' },
  { flag: 'water', key: 'btn_toggle_theme_water', icon: 'water' },
];

/**
 * The dark, vegetation and water toggles of the map controls (boards 03, 06):
 * each flips one flag of the current MapX theme. Filled = on. A fragment, to
 * sit inside the map control group.
 */
export function ThemeToggleButtons() {
  const { theme, toggle } = useTheme();
  const { t } = useI18n();
  return (
    <>
      {toggles.map(({ flag, key, icon }) => (
        <MapControlButton
          key={flag}
          label={t(key)}
          icon={controlIcons[icon]}
          pressed={theme[flag]}
          onClick={() => toggle(flag)}
        />
      ))}
    </>
  );
}

/** The three toggles in their own control group (gallery, standalone use). */
export function ThemeToggle({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <ControlGroup label={t('app_theme')} className={className}>
      <ThemeToggleButtons />
    </ControlGroup>
  );
}
