// SPDX-License-Identifier: GPL-3.0-or-later
// Project creation (docs/projects.md, "Creation"): root and the configured
// creators create a project from an English name; the API checks the name.
import { decodeProject, type Project } from './api';

export type CreateResult = { ok: true; project: Project } | { ok: false; error: string };

export async function createProject(
  name: string,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<CreateResult> {
  try {
    const res = await fetchFn('/api/projects', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    const body: unknown = await res.json().catch(() => null);
    const project = res.status === 201 ? decodeProject(body) : null;
    if (project) return { ok: true, project };
    const error =
      typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
        ? body.error
        : 'failed';
    return { ok: false, error };
  } catch {
    return { ok: false, error: 'failed' };
  }
}

/** Message key of a refusal (legacy texts). */
export function createErrorKey(code: string): string {
  switch (code) {
    case 'name_length':
      return 'project_manage_name_not_in_range';
    case 'name_taken':
      return 'project_manage_name_not_available';
    case 'forbidden':
    case 'sign_in_required':
      return 'project_manage_creation_not_allowed';
    default:
      return 'app_project_create_failed';
  }
}
