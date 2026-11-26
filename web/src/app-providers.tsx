// SPDX-License-Identifier: GPL-3.0-or-later
import { Direction } from 'radix-ui';
import type * as React from 'react';

import { TooltipProvider } from '@/components/ui/tooltip';
import { useI18n } from '@/i18n/context';
import { isRtl } from '@/i18n/languages';
import { ThemeProvider } from '@/theme/ThemeProvider';

/**
 * App-wide context for components: theme, reading direction of the active
 * language (Radix keyboard navigation follows it: ArrowLeft moves forward in
 * Arabic, Persian, Pashto), and the shared tooltip delays.
 */
export function AppProviders({ children }: { children: React.ReactNode }) {
  const { language } = useI18n();
  return (
    <ThemeProvider>
      <Direction.Provider dir={isRtl(language) ? 'rtl' : 'ltr'}>
        <TooltipProvider>{children}</TooltipProvider>
      </Direction.Provider>
    </ThemeProvider>
  );
}
