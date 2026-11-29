// SPDX-License-Identifier: GPL-3.0-or-later
// Keeps the notification center on the signed-in user (or anon) and the
// project shown in the views list, and its server jobs (uploads) for
// publishers and admins.
import { useContext, useEffect, useSyncExternalStore } from 'react';

import { SessionContext } from '@/auth/session';
import { useI18n } from '@/i18n/context';
import { useOptionalProjects } from '@/projects/store';
import { ViewsContext } from '@/views/store';

import type { Center } from './center';
import { watchServerJobs } from './server-jobs';

const noSubscribe = () => () => {};

/** `u<id>` signed in, else `anon` (also while the session is unknown: anon notes are anyone's). */
export function useOwner(): string {
  const session = useContext(SessionContext);
  const state = useSyncExternalStore(
    session?.subscribe ?? noSubscribe,
    () => session?.getSnapshot() ?? null,
  );
  return state?.status === 'signed_in' ? `u${state.user.id}` : 'anon';
}

export function NotificationSync({ center }: { center: Center }) {
  const views = useContext(ViewsContext);
  const project = views?.project ?? null;
  const owner = useOwner();
  const { current } = useOptionalProjects();
  const { t } = useI18n();
  const publisher =
    owner !== 'anon' &&
    current?.id === project &&
    (current?.role === 'publisher' || current?.role === 'admin');
  useEffect(() => center.setScope(owner, project), [center, owner, project]);
  useEffect(
    () => (project && publisher ? watchServerJobs(center, project, owner, t) : undefined),
    [center, project, owner, publisher, t],
  );
  return null;
}
