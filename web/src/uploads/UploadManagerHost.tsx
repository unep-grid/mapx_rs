// SPDX-License-Identifier: GPL-3.0-or-later
// The upload manager of the shell: the project shown and whether the caller
// publishes there (publishers, admins and root, as the API checks).
import { useContext, useEffect } from 'react';

import { useOwner } from '@/notifications/NotificationSync';

import { useOptionalProjects } from '@/projects/store';
import { ViewsContext } from '@/views/store';

import { uploadManager } from './manager';
import { UploadManager } from './UploadManager';

/** Publishers and admins of the open project (root is admin there). */
export function useCanPublish(): { project: string | null; canPublish: boolean } {
  const views = useContext(ViewsContext);
  const project = views?.project ?? null;
  const { current } = useOptionalProjects();
  return {
    project,
    canPublish:
      current?.id === project && (current?.role === 'publisher' || current?.role === 'admin'),
  };
}

export function UploadManagerHost() {
  const { project, canPublish } = useCanPublish();
  const owner = useOwner();
  // Datasets belong to who added them and where.
  useEffect(() => uploadManager.setScope(owner, project), [owner, project]);
  return <UploadManager manager={uploadManager} project={project} canPublish={canPublish} />;
}
