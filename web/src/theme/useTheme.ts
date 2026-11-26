// SPDX-License-Identifier: GPL-3.0-or-later
import { useContext, useSyncExternalStore } from 'react';

import { ThemeContext } from './context';
import type { ThemePreference, ThemeState } from './controller';

export interface UseTheme extends ThemeState {
  setPreference(preference: ThemePreference): void;
}

/** Current theme, its resolved tokens, and the setter. Re-renders on change. */
export function useTheme(): UseTheme {
  const controller = useContext(ThemeContext);
  if (!controller) throw new Error('useTheme must be used inside a ThemeProvider');
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getServerState);
  return { ...state, setPreference: controller.setPreference };
}
