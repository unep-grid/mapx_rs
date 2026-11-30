// SPDX-License-Identifier: GPL-3.0-or-later
// Badges of a view row (docs/views.md, "Badges"), in legacy order: public,
// metadata issue (public views whose source metadata fails the check),
// local (a dropped file: alone), temporary (added from the catalog) or shared (from another project), editable or restricted (own views only),
// metadata and statistics (every listed type: vector, raster, story map,
// custom code).
import type { ViewBadge } from '@/components/view-badge';

import type { ViewItem } from './types';

export function viewBadges(view: ViewItem, project: string | null): ViewBadge[] {
  // A file dropped on the map: only in this browser, no metadata nor statistics on the server.
  if (view.local) return ['local'];
  const shared = view.projectId !== null && project !== null && view.projectId !== project;
  const out: ViewBadge[] = [];
  if (view.isPublic) out.push('public');
  if (view.isPublic && view.metadataCheck && !view.metadataCheck.valid) out.push('issue');
  // Added from the catalog for the session: temporary, rather than shared.
  if (view.temporary) out.push('temporary');
  else if (shared) out.push('shared');
  else out.push(view.editable ? 'editable' : 'restricted');
  out.push('metadata', 'stats');
  return out;
}
