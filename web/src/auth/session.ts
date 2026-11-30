// SPDX-License-Identifier: GPL-3.0-or-later
// The signed-in user (docs/auth.md): a small store outside React, read with
// useSyncExternalStore. The API is on the app origin under /api; the session
// is an HttpOnly cookie the page never sees.
import { createContext, useContext } from 'react';

export interface User {
  id: number;
  email: string;
  language: string | null;
  /** Administers every project (docs/auth.md, "Roles"). */
  isRoot?: boolean;
  /** May create projects (root, or a configured creator). */
  isProjectCreator?: boolean;
  /** Writes custom code views (a configured developer, legacy developer role). */
  isDeveloper?: boolean;
}

export type SessionState =
  { status: 'unknown' } | { status: 'signed_out' } | { status: 'signed_in'; user: User };

/** What the login dialog can tell the user went wrong. */
export type LoginError =
  'email_invalid' | 'too_many_requests' | 'mail_failed' | 'code_invalid' | 'unavailable';

export type Result = { ok: true } | { ok: false; error: LoginError };

const KNOWN: readonly LoginError[] = [
  'email_invalid',
  'too_many_requests',
  'mail_failed',
  'code_invalid',
];

export interface Session {
  subscribe(listener: () => void): () => void;
  getSnapshot(): SessionState;
  refresh(): Promise<void>;
  requestCode(email: string, language: string): Promise<Result>;
  signIn(email: string, code: string, language: string): Promise<Result>;
  /** Signed out only once the API confirms; on failure the session stays. */
  signOut(): Promise<Result>;
}

export const API_BASE = '/api';

async function errorOf(res: Response): Promise<LoginError> {
  try {
    const body: unknown = await res.json();
    const code = typeof body === 'object' && body !== null && 'error' in body ? body.error : null;
    return KNOWN.find((k) => k === code) ?? 'unavailable';
  } catch {
    return 'unavailable';
  }
}

function isUser(v: unknown): v is User {
  return (
    typeof v === 'object' &&
    v !== null &&
    'id' in v &&
    typeof v.id === 'number' &&
    'email' in v &&
    typeof v.email === 'string'
  );
}

export function createSession(fetchFn: typeof fetch = (...a) => fetch(...a)): Session {
  let state: SessionState = { status: 'unknown' };
  /** Sign-ins and sign-outs so far: a refresh started before one is stale. */
  let changes = 0;
  const listeners = new Set<() => void>();
  const set = (next: SessionState) => {
    state = next;
    for (const l of listeners) l();
  };
  const call = (path: string, init: RequestInit = {}) =>
    fetchFn(`${API_BASE}${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: init.body ? { 'content-type': 'application/json' } : undefined,
    });
  const post = async (path: string, body: object): Promise<Response | null> => {
    try {
      return await call(path, { method: 'POST', body: JSON.stringify(body) });
    } catch {
      return null;
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    // Only a valid answer changes the state: on failure the last confirmed
    // state stays (`unknown` at start; the login entry still works). An
    // answer overtaken by a sign-in or sign-out is dropped.
    async refresh() {
      const at = changes;
      let next: SessionState | null = null;
      try {
        const res = await call('/auth/session');
        const body: unknown = res.ok ? await res.json() : null;
        if (typeof body === 'object' && body !== null && 'user' in body) {
          if (body.user === null) next = { status: 'signed_out' };
          else if (isUser(body.user)) next = { status: 'signed_in', user: body.user };
        }
      } catch {
        // Unreachable: keep the state.
      }
      if (next && at === changes) set(next);
    },
    async requestCode(email, language) {
      const res = await post('/auth/code', { email: email.trim(), language });
      if (!res) return { ok: false, error: 'unavailable' };
      return res.ok ? { ok: true } : { ok: false, error: await errorOf(res) };
    },
    async signIn(email, code, language) {
      const res = await post('/auth/session', { email: email.trim(), code: code.trim(), language });
      if (!res) return { ok: false, error: 'unavailable' };
      if (!res.ok) return { ok: false, error: await errorOf(res) };
      const body: unknown = await res.json().catch(() => null);
      if (!isUser(body)) return { ok: false, error: 'unavailable' };
      changes += 1;
      set({ status: 'signed_in', user: body });
      return { ok: true };
    },
    async signOut() {
      try {
        const res = await call('/auth/session', { method: 'DELETE' });
        if (!res.ok) return { ok: false, error: 'unavailable' };
      } catch {
        return { ok: false, error: 'unavailable' };
      }
      changes += 1;
      set({ status: 'signed_out' });
      return { ok: true };
    },
  };
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside SessionContext');
  return s;
}
