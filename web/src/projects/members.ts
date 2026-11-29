// SPDX-License-Identifier: GPL-3.0-or-later
// Project members (docs/projects.md, "Members"): the role matrix of the
// legacy role manager. Each row is a user; its columns (contact, admin,
// publisher, member) include the ones to their right, as in legacy: ticking
// admin ticks publisher and member, unticking member removes the user.
// There is one contact at most: ticking one unticks the previous.

export const COLUMNS = ['contact', 'admin', 'publisher', 'member'] as const;
export type Column = (typeof COLUMNS)[number];
export type MemberRole = 'member' | 'publisher' | 'admin';

export interface Member {
  id: number;
  email: string;
  /** Null: leaves the project (a draft only). */
  role: MemberRole | null;
  contact: boolean;
}

const RANK: Record<MemberRole, number> = { member: 1, publisher: 2, admin: 3 };
const ROLE_OF_RANK: Record<number, MemberRole | null> = {
  0: null,
  1: 'member',
  2: 'publisher',
  3: 'admin',
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isRole = (v: unknown): v is MemberRole =>
  v === 'member' || v === 'publisher' || v === 'admin';

/** `{members: [...]}`: rows without an id, address or known role dropped. */
export function decodeMembers(raw: unknown): Member[] {
  const rows = isObject(raw) && Array.isArray(raw.members) ? raw.members : [];
  return rows.flatMap((r: unknown) =>
    isObject(r) && typeof r.id === 'number' && typeof r.email === 'string' && isRole(r.role)
      ? [{ id: r.id, email: r.email, role: r.role, contact: r.contact === true }]
      : [],
  );
}

/** Whether a column is ticked for a member. */
export function ticked(m: Member, column: Column): boolean {
  if (column === 'contact') return m.contact;
  return m.role !== null && RANK[m.role] >= RANK[column];
}

/** The draft after ticking or unticking one cell, with the legacy inheritance and the single contact. */
export function toggle(
  members: readonly Member[],
  id: number,
  column: Column,
  on: boolean,
): Member[] {
  return members.map((m) => {
    if (m.id !== id) return on && column === 'contact' ? { ...m, contact: false } : m;
    if (column === 'contact')
      return on ? { ...m, role: 'admin', contact: true } : { ...m, contact: false };
    const rank = on ? Math.max(RANK[column], m.role ? RANK[m.role] : 0) : RANK[column] - 1;
    const role = ROLE_OF_RANK[rank] ?? null;
    return { ...m, role, contact: m.contact && role === 'admin' };
  });
}

export interface MemberChange {
  userId: number;
  role: MemberRole | null;
  contact: boolean;
  /** The state the edit started from: the API refuses the change (409) when it is no longer so. */
  expected: { role: MemberRole | null; contact: boolean };
}

/** One line of the recap: what a user gains and loses. */
export interface ChangeSummary {
  email: string;
  added: Column[];
  removed: Column[];
}

const columnsOf = (m: Member | undefined): Column[] =>
  m ? COLUMNS.filter((c) => ticked(m, c)) : [];

/** The changes of `draft` against `saved`, and their recap. */
export function changesOf(
  saved: readonly Member[],
  draft: readonly Member[],
): { changes: MemberChange[]; summary: ChangeSummary[] } {
  const before = new Map(saved.map((m) => [m.id, m]));
  const changes: MemberChange[] = [];
  const summary: ChangeSummary[] = [];
  for (const m of draft) {
    const was = columnsOf(before.get(m.id));
    const now = columnsOf(m);
    const added = now.filter((c) => !was.includes(c));
    const removed = was.filter((c) => !now.includes(c));
    if (added.length === 0 && removed.length === 0) continue;
    const prior = before.get(m.id);
    changes.push({
      userId: m.id,
      role: m.role,
      contact: m.contact,
      expected: { role: prior?.role ?? null, contact: prior?.contact ?? false },
    });
    summary.push({ email: m.email, added, removed });
  }
  return { changes, summary };
}

export type MembersResult = { ok: true; members: Member[] } | { ok: false; error: string };

export interface MembersApi {
  list(project: string): Promise<MembersResult>;
  update(project: string, changes: MemberChange[]): Promise<MembersResult>;
  add(project: string, email: string): Promise<MembersResult>;
}

export function createMembersApi(fetchFn: typeof fetch = (...a) => fetch(...a)): MembersApi {
  const call = async (project: string, init?: RequestInit): Promise<MembersResult> => {
    try {
      const res = await fetchFn(`/api/projects/${encodeURIComponent(project)}/members`, {
        credentials: 'same-origin',
        ...init,
        headers: init?.body ? { 'content-type': 'application/json' } : undefined,
      });
      const body: unknown = await res.json().catch(() => null);
      if (res.ok) return { ok: true, members: decodeMembers(body) };
      return {
        ok: false,
        error: isObject(body) && typeof body.error === 'string' ? body.error : 'failed',
      };
    } catch {
      return { ok: false, error: 'failed' };
    }
  };
  return {
    list: (project) => call(project),
    update: (project, changes) =>
      call(project, { method: 'PUT', body: JSON.stringify({ changes }) }),
    add: (project, email) => call(project, { method: 'POST', body: JSON.stringify({ email }) }),
  };
}

/**
 * The draft on a new list from the API (after adding an account): rows
 * edited here keep their edit while the API still has the state they
 * started from; every other row takes the new state.
 */
export function rebase(
  saved: readonly Member[],
  draft: readonly Member[],
  next: readonly Member[],
): Member[] {
  const before = new Map(saved.map((m) => [m.id, m]));
  const edited = new Map(draft.map((m) => [m.id, m]));
  return next.map((m) => {
    const was = before.get(m.id);
    const edit = edited.get(m.id);
    const same = was !== undefined && was.role === m.role && was.contact === m.contact;
    return same && edit ? edit : m;
  });
}

/** Message key of an API error code. */
export function memberErrorKey(code: string): string {
  switch (code) {
    case 'one_contact':
      return 'project_roles_error_multiple_contacts';
    case 'contact_must_be_admin':
      return 'project_roles_error_contact_inheritance';
    case 'own_admin_role':
      return 'app_members_own_admin';
    case 'last_admin':
      return 'app_members_last_admin';
    case 'conflict':
      return 'app_members_conflict';
    case 'already_member':
      return 'error_email_is_member';
    case 'no_account':
      return 'app_members_no_account';
    case 'email_invalid':
      return 'error_email_not_valid';
    default:
      return 'app_members_failed';
  }
}
