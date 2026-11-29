// SPDX-License-Identifier: GPL-3.0-or-later
// Keeps the notification center on the project shown in the views list, and
// its server jobs (uploads) for publishers and admins.
import { useContext, useEffect } from 'react';

import { useI18n } from '@/i18n/context';
import { useOptionalProjects } from '@/projects/store';
import { ViewsContext } from '@/views/store';

import type { Center } from './center';
import { watchServerJobs } from './server-jobs';

export function NotificationSync({ center }: { center: Center }) {
  const views = useContext(ViewsContext);
  const project = views?.project ?? null;
  const { current } = useOptionalProjects();
  const { t } = useI18n();
  const publisher = current?.id === project && (current?.role === 'publisher' || current?.role === 'admin');
  useEffect(() => center.setProject(project), [center, project]);
  useEffect(() => (project && publisher ? watchServerJobs(center, project, t) : undefined), [center, project, publisher, t]);
  return null;
}
