// SPDX-License-Identifier: GPL-3.0-or-later
// Component gallery at /gallery (docs/design.md, "Components"): every
// component in every state, in a light and a dark column side by side.
import { useState } from 'react';

import { PortalContainerContext } from '@/lib/portal';
import { getTheme, type ThemeId } from '@/mapx-style/themes';
import { ThemeToggle } from '@/theme/ThemeToggle';

import { Specimens } from './Specimens';

/**
 * A region drawn in one theme whatever the page theme. Floating content
 * (menus, dialogs, tooltips) portals into it, so it keeps that theme.
 */
function ThemeColumn({ theme }: { theme: ThemeId }) {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const headingId = `gallery-${theme}`;
  return (
    <section
      ref={setContainer}
      data-mx-theme={theme}
      data-theme={getTheme(theme).dark ? 'dark' : 'light'}
      aria-labelledby={headingId}
      className="min-w-0 rounded-lg border bg-background p-4 text-foreground"
    >
      <h2 id={headingId} className="mb-4 text-title font-semibold">
        {getTheme(theme).label.en ?? theme}
      </h2>
      <PortalContainerContext value={container}>
        <Specimens />
      </PortalContainerContext>
    </section>
  );
}

export function Gallery() {
  return (
    <main id="gallery-top" data-gallery="" className="mx-auto flex max-w-[110rem] flex-col gap-4 p-4">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title font-semibold">Component gallery</h1>
          <p className="text-small text-muted-foreground">
            Hover, active and focus samples are drawn at rest from the components&apos; own classes; open surfaces
            are shown as static previews next to the live controls.
          </p>
        </div>
        <ThemeToggle />
      </header>
      <div className="grid gap-4 xl:grid-cols-2">
        <ThemeColumn theme="color_light" />
        <ThemeColumn theme="color_dark" />
      </div>
    </main>
  );
}
