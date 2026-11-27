// SPDX-License-Identifier: GPL-3.0-or-later
import { createSession } from './session';

type Handler = (url: string, init: RequestInit | undefined) => { status: number; body?: unknown } | Promise<never>;

function fakeFetch(handler: Handler) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const r = await handler(url, init);
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

const ADA = { id: 7, email: 'ada@example.org', language: 'fr' };

describe('session', () => {
  it('starts unknown, then reads the signed-in user', async () => {
    const f = fakeFetch(() => ({ status: 200, body: { user: ADA } }));
    const s = createSession(f.fn);
    expect(s.getSnapshot().status).toBe('unknown');
    await s.refresh();
    expect(s.getSnapshot()).toEqual({ status: 'signed_in', user: ADA });
    expect(f.calls[0]?.url).toBe('/api/auth/session');
    expect(f.calls[0]?.init?.credentials).toBe('same-origin');
  });

  it('is signed out without a user, on errors, and when the API cannot be reached', async () => {
    const none = createSession(fakeFetch(() => ({ status: 200, body: { user: null } })).fn);
    await none.refresh();
    expect(none.getSnapshot().status).toBe('signed_out');
    const s = createSession(fakeFetch(() => ({ status: 503, body: { error: 'unavailable' } })).fn);
    await s.refresh();
    expect(s.getSnapshot().status).toBe('signed_out');
    const down = createSession(fakeFetch(() => Promise.reject(new TypeError('offline'))).fn);
    await down.refresh();
    expect(down.getSnapshot().status).toBe('signed_out');
  });

  it('requests a code with the email and the interface language', async () => {
    const f = fakeFetch(() => ({ status: 202, body: { sent: true } }));
    const s = createSession(f.fn);
    expect(await s.requestCode(' ada@example.org ', 'fr')).toEqual({ ok: true });
    expect(f.calls[0]?.url).toBe('/api/auth/code');
    expect(f.calls[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(f.calls[0]?.init?.body))).toEqual({ email: 'ada@example.org', language: 'fr' });
  });

  it('maps API errors to login errors', async () => {
    const cases: [number, unknown, string][] = [
      [400, { error: 'email_invalid' }, 'email_invalid'],
      [429, { error: 'too_many_requests' }, 'too_many_requests'],
      [502, { error: 'mail_failed' }, 'mail_failed'],
      [503, { error: 'unavailable' }, 'unavailable'],
      [500, { error: 'surprise' }, 'unavailable'],
      [500, 'not json', 'unavailable'],
    ];
    for (const [status, body, error] of cases) {
      const s = createSession(fakeFetch(() => ({ status, body })).fn);
      expect(await s.requestCode('a@x.org', 'en')).toEqual({ ok: false, error });
    }
    const offline = createSession(fakeFetch(() => Promise.reject(new TypeError('offline'))).fn);
    expect(await offline.requestCode('a@x.org', 'en')).toEqual({ ok: false, error: 'unavailable' });
  });

  it('signs in, notifies, and signs out', async () => {
    const f = fakeFetch((url, init) => (init?.method === 'DELETE' ? { status: 204 } : url.endsWith('/session') ? { status: 200, body: ADA } : { status: 401 }));
    const s = createSession(f.fn);
    const seen: string[] = [];
    s.subscribe(() => seen.push(s.getSnapshot().status));
    expect(await s.signIn('ada@example.org', ' 012345 ', 'fr')).toEqual({ ok: true });
    expect(JSON.parse(String(f.calls[0]?.init?.body))).toEqual({ email: 'ada@example.org', code: '012345', language: 'fr' });
    expect(s.getSnapshot()).toEqual({ status: 'signed_in', user: ADA });
    expect(await s.signOut()).toEqual({ ok: true });
    expect(f.calls[1]?.init?.method).toBe('DELETE');
    expect(s.getSnapshot().status).toBe('signed_out');
    expect(seen).toEqual(['signed_in', 'signed_out']);
  });

  it('stays signed in when signing out fails', async () => {
    for (const handler of [() => ({ status: 500 }), () => Promise.reject(new TypeError('offline'))] as Handler[]) {
      const s = createSession(fakeFetch((url, init) => (init?.method === 'POST' ? { status: 200, body: ADA } : handler(url, init))).fn);
      await s.signIn('ada@example.org', '012345', 'fr');
      expect(await s.signOut()).toEqual({ ok: false, error: 'unavailable' });
      expect(s.getSnapshot().status).toBe('signed_in');
    }
  });

  it('keeps the session state on a refused code', async () => {
    const s = createSession(fakeFetch(() => ({ status: 401, body: { error: 'code_invalid' } })).fn);
    await s.refresh();
    expect(await s.signIn('a@x.org', '000000', 'en')).toEqual({ ok: false, error: 'code_invalid' });
    expect(s.getSnapshot().status).toBe('signed_out');
  });
});
