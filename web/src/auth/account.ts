// SPDX-License-Identifier: GPL-3.0-or-later
// The account of the signed-in user (docs/auth.md, "Account"): profile and
// memberships, the language of its mails, an e-mail change proven by a code
// sent to the new address, and the deletion of the account.
import { decodeI18n } from '@/views/decode';
import type { I18nText } from '@/views/types';

export interface Membership {
  projectId: string;
  title: I18nText;
  role: string;
}

export interface Account {
  email: string;
  language: string | null;
  memberships: Membership[];
}

/** An answer: the value, or the API's error code (and the projects of `last_admin`). */
export type AccountAnswer<T> =
  { ok: true; value: T } | { ok: false; error: string; projects?: string[] };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function decodeAccount(raw: unknown): Account | null {
  if (!isObject(raw) || !isObject(raw.user) || !str(raw.user.email)) return null;
  const list = Array.isArray(raw.memberships) ? raw.memberships.filter(isObject) : [];
  return {
    email: str(raw.user.email),
    language: str(raw.user.language) || null,
    memberships: list
      .filter((m) => str(m.projectId))
      .map((m) => ({ projectId: str(m.projectId), title: decodeI18n(m.title), role: str(m.role) })),
  };
}

async function call<T>(
  method: string,
  path: string,
  body: unknown,
  read: (b: unknown) => T,
  fetchFn: typeof fetch,
): Promise<AccountAnswer<T>> {
  try {
    const res = await fetchFn(`/api/auth/account${path}`, {
      method,
      credentials: 'same-origin',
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
        error: str(b.error) || `http_${res.status}`,
        ...(projects ? { projects } : {}),
      };
    }
    return { ok: true, value: read(json) };
  } catch {
    return { ok: false, error: 'network' };
  }
}

type F = typeof fetch;
const fetcher: F = (...a) => fetch(...a);

export const fetchAccount = (fetchFn: F = fetcher) =>
  call('GET', '', undefined, decodeAccount, fetchFn);
export const setAccountLanguage = (language: string | null, fetchFn: F = fetcher) =>
  call('PUT', '', { language }, () => language, fetchFn);
export const requestEmailCode = (email: string, fetchFn: F = fetcher) =>
  call('POST', '/email/code', { email }, () => true, fetchFn);
export const confirmEmail = (email: string, code: string, fetchFn: F = fetcher) =>
  call(
    'POST',
    '/email',
    { email, code },
    (b) => (isObject(b) && isObject(b.user) ? str(b.user.email) : email),
    fetchFn,
  );
export const deleteAccount = (confirm: string, fetchFn: F = fetcher) =>
  call('DELETE', '', { confirm }, () => true, fetchFn);
