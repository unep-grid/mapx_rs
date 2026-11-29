// SPDX-License-Identifier: GPL-3.0-or-later
import { useContext, useSyncExternalStore } from 'react';

import { ThemeContext } from './context';
import type { ThemeController, ThemeState } from './controller';

export interface UseTheme extends ThemeState {
  setPreference: ThemeController['setPreference'];
  toggle: ThemeController['toggle'];
}

/** Current theme and its actions. Re-renders on change. */
export function useTheme(): UseTheme {
  const controller = useContext(ThemeContext);
  if (!controller) throw new Error('useTheme must be used inside a ThemeProvider');
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getServerState,
  );
  return { ...state, setPreference: controller.setPreference, toggle: controller.toggle };
}
