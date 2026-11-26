// SPDX-License-Identifier: GPL-3.0-or-later
import { type ReactNode, useLayoutEffect, useState } from 'react';

import { ThemeContext } from './context';
import { createThemeController, type ThemeController } from './controller';

export interface ThemeProviderProps {
  /** Defaults to a controller bound to the browser (localStorage, matchMedia, <html>). */
  controller?: ThemeController;
  children: ReactNode;
}

export function ThemeProvider({ controller: given, children }: ThemeProviderProps) {
  const [owned] = useState(() => given ?? createThemeController());
  const controller = given ?? owned;
  // Before paint, so an explicit choice never flashes the system theme.
  useLayoutEffect(() => controller.connect(), [controller]);
  return <ThemeContext value={controller}>{children}</ThemeContext>;
}
