// SPDX-License-Identifier: GPL-3.0-or-later
// The member search of a project, as the view editor may ask it
// (`GET /projects/{id}/views/{view}/edit/members`): the one list behind the
// user picker (D-24). Projects have thousands of members: searched on the
// server, by pages.
import type { SearchPage, SearchRequest } from '@/components/search-browser';

export const MEMBER_ROLES = ['member', 'publisher', 'admin'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** A member as the search gives it; a stored one has its id, maybe its address. */
export interface MemberItem {
  id: string;
  /** Null: the caller does not see the project's members. */
  email: string | null;
  role?: MemberRole;
}

/** What the matches of the text hold, by role. */
export interface MemberFacets {
  roles: Record<string, number>;
}

export type MemberSearch = (
  project: string,
  view: string,
  request: SearchRequest,
  signal: AbortSignal,
) => Promise<SearchPage<MemberItem, MemberFacets>>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

/** The answer of the route; anything else: an empty page. */
export function decodeMemberPage(body: unknown): SearchPage<MemberItem, MemberFacets> {
  const b = isObject(body) ? body : {};
  const items = (Array.isArray(b.members) ? b.members : []).flatMap((m): MemberItem[] =>
    isObject(m) && typeof m.id === 'string'
      ? [
          {
            id: m.id,
            email: typeof m.email === 'string' ? m.email : null,
            role: MEMBER_ROLES.find((r) => r === m.role),
          },
        ]
      : [],
  );
  return {
    items,
    total: count(b.total) ?? items.length,
    next: count(b.next),
    facets: {
      roles: Object.fromEntries(
        Object.entries(isObject(b.roles) ? b.roles : {}).filter(
          (e): e is [string, number] => typeof e[1] === 'number',
        ),
      ),
    },
  };
}

export function createMemberSearch(fetchFn: typeof fetch = (...a) => fetch(...a)): MemberSearch {
  return async (project, view, request, signal) => {
    const p = new URLSearchParams();
    if (request.text) p.set('q', request.text);
    if (request.filters.role) p.set('role', request.filters.role);
    if (request.offset) p.set('offset', String(request.offset));
    const url = `/api/projects/${encodeURIComponent(project)}/views/${encodeURIComponent(view)}/edit/members`;
    const query = p.toString();
    const res = await fetchFn(query ? `${url}?${query}` : url, {
      credentials: 'same-origin',
      signal,
    });
    if (!res.ok) throw new Error(`member search: ${res.status}`);
    return decodeMemberPage(await res.json());
  };
}
