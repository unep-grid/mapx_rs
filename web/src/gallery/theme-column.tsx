// SPDX-License-Identifier: GPL-3.0-or-later
// A region drawn in one MapX theme whatever the page theme. Floating content
// (menus, dialogs, tooltips) portals into it, so it keeps that theme.
import { useState } from 'react';
import type * as React from 'react';

import { PortalContainerContext } from '@/lib/portal';
import { cn } from '@/lib/utils';
import { getTheme, type ThemeId } from '@/mapx-style/themes';

export const STAGE_THEMES: readonly ThemeId[] = ['color_light', 'color_dark'];

export const themeName = (theme: ThemeId) => getTheme(theme).label.en ?? theme;

export function ThemeColumn({
  theme,
  label,
  children,
  className,
}: {
  theme: ThemeId;
  /** The region's name (default: the theme's name). */
  label?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  return (
    <section
      ref={setContainer}
      data-mx-theme={theme}
      data-theme={getTheme(theme).dark ? 'dark' : 'light'}
      aria-label={label ?? themeName(theme)}
      className={cn('relative min-w-0 rounded-lg bg-background p-4 text-foreground', className)}>
      <PortalContainerContext value={container}>{children}</PortalContainerContext>
    </section>
  );
}
