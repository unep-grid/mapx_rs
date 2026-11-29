// SPDX-License-Identifier: GPL-3.0-or-later
// Invitations (docs/projects.md, "Invitations"; D-17): an admin invites an
// address; the mailed link opens the app with `?invitation=<token>`; the
// owner of the address signs in and accepts.
import { decodeI18n } from '@/views/decode';
import type { I18nText } from '@/views/types';

export const INVITATION_PARAM = 'invitation';

export type InvitationState = 'open' | 'accepted' | 'expired';

/** An open link names its project and address; a spent or expired one, only its state. */
export type InvitationPreview =
  | {
      state: 'open';
      projectId: string;
      projectTitle: I18nText;
      email: string;
      /** Null when signed out. */ forYou: boolean | null;
    }
  | { state: 'accepted' | 'expired' };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const STATES: readonly InvitationState[] = ['open', 'accepted', 'expired'];

export function decodePreview(raw: unknown): InvitationPreview | null {
  if (!isObject(raw)) return null;
  const state = STATES.find((s) => s === raw.state);
  if (state === 'accepted' || state === 'expired') return { state };
  if (state !== 'open' || typeof raw.projectId !== 'string' || typeof raw.email !== 'string')
    return null;
  const forYou = typeof raw.forYou === 'boolean' ? raw.forYou : null;
  return {
    state,
    projectId: raw.projectId,
    projectTitle: decodeI18n(raw.projectTitle),
    email: raw.email,
    forYou,
  };
}

export type Answer<T> = { ok: true; value: T } | { ok: false; error: string };

export interface InvitationsApi {
  invite(project: string, email: string, message: string): Promise<Answer<{ email: string }>>;
  /** Null value: no such invitation (or its project is gone). */
  preview(token: string): Promise<Answer<InvitationPreview | null>>;
  accept(token: string): Promise<Answer<{ projectId: string }>>;
}

export function createInvitationsApi(
  fetchFn: typeof fetch = (...a) => fetch(...a),
): InvitationsApi {
  const call = async (
    path: string,
    init?: RequestInit,
  ): Promise<{ status: number; body: unknown } | null> => {
    try {
      const res = await fetchFn(`/api/projects${path}`, {
        credentials: 'same-origin',
        ...init,
        headers: init?.body ? { 'content-type': 'application/json' } : undefined,
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    } catch {
      return null;
    }
  };
  const errorOf = (r: { body: unknown } | null) =>
    r && isObject(r.body) && typeof r.body.error === 'string' ? r.body.error : 'failed';
  return {
    async invite(project, email, message) {
      const r = await call(`/${encodeURIComponent(project)}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ email, message: message.trim() ? message : null }),
      });
      return r?.status === 201 ? { ok: true, value: { email } } : { ok: false, error: errorOf(r) };
    },
    async preview(token) {
      const r = await call('/invitations/preview', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      if (r?.status === 404) return { ok: true, value: null };
      const preview = r?.status === 200 ? decodePreview(r.body) : null;
      return preview ? { ok: true, value: preview } : { ok: false, error: errorOf(r) };
    },
    async accept(token) {
      const r = await call('/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      const projectId =
        r?.status === 200 && isObject(r.body) && typeof r.body.projectId === 'string'
          ? r.body.projectId
          : null;
      return projectId ? { ok: true, value: { projectId } } : { ok: false, error: errorOf(r) };
    },
  };
}

/** The invitation token of a URL, if any. */
export const invitationOf = (href: string): string | null =>
  new URL(href).searchParams.get(INVITATION_PARAM) || null;

/** The URL without its invitation token (after use or dismissal). */
export function withoutInvitation(href: string): string {
  const url = new URL(href);
  url.searchParams.delete(INVITATION_PARAM);
  return url.href;
}

/** Message key of an error of the invite route. */
export function inviteErrorKey(code: string): string {
  switch (code) {
    case 'already_member':
      return 'error_email_is_member';
    case 'email_invalid':
      return 'error_email_not_valid';
    case 'mail_failed':
      return 'app_invite_mail_failed';
    case 'message_too_long':
      return 'app_invite_message_long';
    case 'too_many_requests':
      return 'app_invite_too_many';
    default:
      return 'app_invite_failed';
  }
}
