// SPDX-License-Identifier: GPL-3.0-or-later
// Read mails caught by Mailpit (stack service `mail`, http://mail.mapx.rs)
// through its REST API. Base URL: MAPX_MAILPIT_URL.

export interface Mail {
  id: string;
  from: string;
  to: string[];
  subject: string;
  text: string;
  html: string;
  date: string;
}

export interface WaitOptions {
  /** Give up after this long (default 10 s). */
  timeoutMs?: number;
  /** Delay between polls (default 200 ms). */
  intervalMs?: number;
  /** Mailpit base URL (default mailpitUrl()). */
  baseUrl?: string;
}

interface Address {
  Name: string;
  Address: string;
}

interface Summary {
  ID: string;
  To: Address[] | null;
  Cc: Address[] | null;
  Bcc: Address[] | null;
}

interface Message {
  ID: string;
  From: Address | null;
  To: Address[] | null;
  Subject: string;
  Text: string;
  HTML: string;
  Date: string;
}

export function mailpitUrl(): string {
  return process.env.MAPX_MAILPIT_URL ?? 'http://mail.mapx.rs';
}

async function getJson<T>(baseUrl: string, path: string): Promise<T> {
  const res = await fetch(new URL(path, baseUrl), { signal: AbortSignal.timeout(5_000) });
  if (!res.ok) throw new Error(`mailpit ${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** True when the Mailpit API answers. */
export async function mailpitReachable(baseUrl = mailpitUrl()): Promise<boolean> {
  try {
    await getJson(baseUrl, '/api/v1/info');
    return true;
  } catch {
    return false;
  }
}

function addressed(summary: Summary, address: string): boolean {
  const want = address.toLowerCase();
  return [summary.To, summary.Cc, summary.Bcc].some((list) =>
    (list ?? []).some((a) => a.Address.toLowerCase() === want),
  );
}

/**
 * Latest mail sent to `address` (To, Cc or Bcc; exact, case-insensitive),
 * polling until one arrives or the timeout expires.
 */
export async function latestMailFor(address: string, options: WaitOptions = {}): Promise<Mail> {
  const { timeoutMs = 10_000, intervalMs = 200, baseUrl = mailpitUrl() } = options;
  const query = new URLSearchParams({ query: `to:"${address}"`, limit: '50' });
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // Mailpit lists newest first; its search is not exact, so filter here.
    const { messages } = await getJson<{ messages: Summary[] }>(
      baseUrl,
      `/api/v1/search?${query.toString()}`,
    );
    const hit = messages.find((m) => addressed(m, address));
    if (hit) {
      const m = await getJson<Message>(baseUrl, `/api/v1/message/${encodeURIComponent(hit.ID)}`);
      return {
        id: m.ID,
        from: m.From?.Address ?? '',
        to: (m.To ?? []).map((a) => a.Address),
        subject: m.Subject,
        text: m.Text,
        html: m.HTML,
        date: m.Date,
      };
    }
    if (Date.now() >= deadline) {
      throw new Error(`no mail for ${address} within ${timeoutMs} ms`);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}
