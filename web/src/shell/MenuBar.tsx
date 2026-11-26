// SPDX-License-Identifier: GPL-3.0-or-later
import { Layers, Settings, Wrench } from 'lucide-react';
import type * as React from 'react';

import { IconButton } from '@/components/icon-button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useI18n } from '@/i18n/context';
import { LanguageSwitcher } from '@/i18n/LanguageSwitcher';
import { ThemeToggle } from '@/theme/ThemeToggle';

import type { PanelSide } from './layout';

export interface SheetToggle {
  side: PanelSide;
  controls: string;
  label: string;
  ref: React.Ref<HTMLButtonElement>;
}

export interface MenuBarProps {
  /** Narrow screens: panel toggles, and settings in a popover. */
  narrow: boolean;
  sheet: PanelSide | null;
  onSheet: (side: PanelSide | null) => void;
  toggles: SheetToggle[];
}

const icons = { left: Layers, right: Wrench } as const;

/** Top bar: brand, panel toggles on narrow screens, language and theme. */
export function MenuBar({ narrow, sheet, onSheet, toggles }: MenuBarProps) {
  const { t } = useI18n();
  const settings = (
    <>
      <LanguageSwitcher />
      <ThemeToggle />
    </>
  );
  return (
    <header
      data-slot="menu-bar"
      className="pointer-events-auto flex min-h-12 shrink-0 items-center gap-2 rounded-lg border bg-card px-2 py-1 shadow-md"
    >
      <h1 className="px-1 text-title font-semibold">{t('brand')}</h1>
      {narrow &&
        toggles.map(({ side, controls, label, ref }) => {
          const Icon = icons[side];
          return (
            <IconButton
              key={side}
              ref={ref}
              aria-label={label}
              aria-expanded={sheet === side}
              aria-controls={controls}
              variant={sheet === side ? 'secondary' : 'ghost'}
              onClick={() => onSheet(sheet === side ? null : side)}
            >
              <Icon />
            </IconButton>
          );
        })}
      <div className="ms-auto flex items-center gap-2">
        {narrow ? (
          <Popover>
            <PopoverTrigger asChild>
              <IconButton aria-label={t('title_settings')}>
                <Settings />
              </IconButton>
            </PopoverTrigger>
            <PopoverContent align="end" className="flex w-auto flex-col items-start gap-3">
              {settings}
            </PopoverContent>
          </Popover>
        ) : (
          settings
        )}
      </div>
    </header>
  );
}
