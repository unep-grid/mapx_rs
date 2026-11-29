// SPDX-License-Identifier: GPL-3.0-or-later
import { Direction } from 'radix-ui';
import type * as React from 'react';
import { useEffect, useState } from 'react';

import { createSession, type Session, SessionContext } from '@/auth/session';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useI18n } from '@/i18n/context';
import { isRtl } from '@/i18n/languages';
import { ProjectsProvider } from '@/projects/ProjectsProvider';
import type { ProjectStore } from '@/projects/store';
import { ThemeProvider } from '@/theme/ThemeProvider';

/**
 * App-wide context for components: theme, reading direction of the active
 * language (Radix keyboard navigation follows it: ArrowLeft moves forward in
 * Arabic, Persian, Pashto), the shared tooltip delays, and the session (read
 * once at start) and the current project (docs/projects.md). `session` and
 * `projects` let tests pass their own.
 */
export function AppProviders({
  children,
  session: given,
  projects,
}: {
  children: React.ReactNode;
  session?: Session;
  projects?: ProjectStore;
}) {
  const { language } = useI18n();
  const [session] = useState(() => given ?? createSession());
  useEffect(() => {
    if (session.getSnapshot().status === 'unknown') void session.refresh();
  }, [session]);
  return (
    <SessionContext value={session}>
      <ProjectsProvider store={projects}>
        <ThemeProvider>
          <Direction.Provider dir={isRtl(language) ? 'rtl' : 'ltr'}>
            <TooltipProvider>{children}</TooltipProvider>
          </Direction.Provider>
        </ThemeProvider>
      </ProjectsProvider>
    </SessionContext>
  );
}
