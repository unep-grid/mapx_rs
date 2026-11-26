// SPDX-License-Identifier: GPL-3.0-or-later
import { createContext, useContext } from 'react';

/**
 * Element that popovers, menus, dialogs and tooltips portal into. Unset, they
 * go to `document.body`. A region with its own `data-theme` (the component
 * gallery) sets it, so floating content keeps the region's theme.
 */
export const PortalContainerContext = createContext<HTMLElement | null>(null);

/** Portal target for Radix `Portal` (`undefined` means `document.body`). */
export function usePortalContainer(): HTMLElement | undefined {
  return useContext(PortalContainerContext) ?? undefined;
}
