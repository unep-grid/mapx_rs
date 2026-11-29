// SPDX-License-Identifier: GPL-3.0-or-later
// Root user management (docs/auth.md, "Users"): the accounts, searched by
// address; disable or enable one; delete one.
import type { AccountAnswer } from './account';

export interface UserRow {
  id: number;
  email: string;
  isValidated: boolean;
  isDisabled: boolean;
  lastVisitAt: string | null;
  projects: number;
  isRoot: boolean;
  isProjectCreator: boolean;
}

export interface UserPage {
  users: UserRow[];
  total: number;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function decodeUsers(raw: unknown): UserPage | null {
  if (!isObject(raw) || !Array.isArray(raw.users)) return null;
  const users = raw.users.filter(isObject).flatMap((u): UserRow[] =>
    typeof u.id === 'number' && typeof u.email === 'string'
      ? [
          {
            id: u.id,
            email: u.email,
            isValidated: u.isValidated === true,
            isDisabled: u.isDisabled === true,
            lastVisitAt: typeof u.lastVisitAt === 'string' ? u.lastVisitAt : null,
            projects: typeof u.projects === 'number' ? u.projects : 0,
            isRoot: u.isRoot === true,
            isProjectCreator: u.isProjectCreator === true,
          },
        ]
      : [],
  );
  return { users, total: typeof raw.total === 'number' ? raw.total : users.length };
}

type F = typeof fetch;
const fetcher: F = (...a) => fetch(...a);

async function call<T>(
  method: string,
  path: string,
  body: unknown,
  read: (b: unknown) => T,
  fetchFn: F,
  signal?: AbortSignal,
): Promise<AccountAnswer<T>> {
  try {
    const res = await fetchFn(`/api/users${path}`, {
      method,
      credentials: 'same-origin',
      signal,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json: unknown = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) {
      const b = isObject(json) ? json : {};
      const projects = Array.isArray(b.projects)
        ? b.projects.filter((p): p is string => typeof p === 'string')
        : undefined;
      return {
        ok: false,
        error: typeof b.error === 'string' ? b.error : `http_${res.status}`,
        ...(projects ? { projects } : {}),
      };
    }
    return { ok: true, value: read(json) };
  } catch {
    return { ok: false, error: 'network' };
  }
}

export const listUsers = (
  q: string,
  offset: number,
  limit: number,
  signal?: AbortSignal,
  fetchFn: F = fetcher,
) =>
  call(
    'GET',
    `?${new URLSearchParams({ q, offset: String(offset), limit: String(limit) })}`,
    undefined,
    decodeUsers,
    fetchFn,
    signal,
  );
export const setUserDisabled = (id: number, disabled: boolean, fetchFn: F = fetcher) =>
  call('PUT', `/${id}/disabled`, { disabled }, () => disabled, fetchFn);
export const deleteUser = (id: number, fetchFn: F = fetcher) =>
  call('DELETE', `/${id}`, undefined, () => true, fetchFn);
