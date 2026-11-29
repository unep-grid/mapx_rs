// SPDX-License-Identifier: GPL-3.0-or-later
// Provides the project store (docs/projects.md): opens the project at start,
// reopens it after a sign-in or sign-out (roles and visibility change) and
// when the browser goes back or forward (?project= changed).
import type * as React from 'react';
import { useEffect, useState } from 'react';

import { useSession } from '@/auth/session';

import { createProjectsApi } from './api';
import { createProjectStore, type ProjectStore, ProjectsContext } from './store';

export function ProjectsProvider({
  children,
  store: given,
}: {
  children: React.ReactNode;
  store?: ProjectStore;
}) {
  const session = useSession();
  const [store] = useState(() => given ?? createProjectStore({ api: createProjectsApi() }));

  useEffect(() => {
    void store.start();
    const onPop = () => void store.start();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [store]);

  // The first answer of the session only confirms what the cookie already
  // told the API: reload on a change made after it (sign in, sign out).
  useEffect(() => {
    const key = () => {
      const s = session.getSnapshot();
      return s.status === 'signed_in' ? `user:${s.user.id}` : s.status;
    };
    let last = key();
    return session.subscribe(() => {
      const now = key();
      if (now !== last && last !== 'unknown') void store.refresh();
      last = now;
    });
  }, [session, store]);

  return <ProjectsContext value={store}>{children}</ProjectsContext>;
}
