// SPDX-License-Identifier: GPL-3.0-or-later
// Read mails caught by Mailpit (stack service `mail`, http://mail.mapx.rs)
// through its REST API. Base URL: MAPX_MAILPIT_URL.

export interface Mail {
  id: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  html: string;
  date: string;
}

export interface WaitOptions {
  /** Overall budget for every request and poll (default 10 s). */
  timeoutMs?: number;
  /** Delay between polls (default 200 ms). */
  intervalMs?: number;
  /** Search results per request (default 50). */
  pageSize?: number;
  /** Mailpit base URL (default mailpitUrl()). */
  baseUrl?: string;
  /** Only mails received at or after this time (epoch ms): a fixed address keeps older mails. */
  since?: number;
  /** Only mails with this subject (a fixed address also gets other mails). */
  subject?: string;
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
  /** ISO 8601, when Mailpit received it. */
  Created: string;
  Subject: string;
}

interface SearchPage {
  messages: Summary[];
  messages_count: number;
}

interface Message extends Summary {
  From: Address | null;
  Subject: string;
  Text: string;
  HTML: string;
  Date: string;
}

/** Nothing answered at the Mailpit URL (no route, refused, DNS). */
export class MailpitUnreachable extends Error {}

class DeadlineExceeded extends Error {}

export function mailpitUrl(): string {
  return process.env.MAPX_MAILPIT_URL ?? 'http://mail.mapx.rs';
}

function isTimeout(err: unknown): boolean {
  return err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
}

/** GET JSON before `deadline`; HTTP errors and bad JSON throw plain Errors. */
async function getJson<T>(baseUrl: string, path: string, deadline: number): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new DeadlineExceeded();
  const signal = AbortSignal.timeout(remaining);
  let res: Response;
  try {
    res = await fetch(new URL(path, baseUrl), { signal });
  } catch (err) {
    if (isTimeout(err)) throw new DeadlineExceeded();
    throw new MailpitUnreachable(`mailpit ${baseUrl}: ${String(err)}`, { cause: err });
  }
  if (!res.ok) throw new Error(`mailpit ${path}: HTTP ${res.status}`);
  let body: string;
  try {
    body = await res.text();
  } catch (err) {
    if (isTimeout(err)) throw new DeadlineExceeded();
    throw err;
  }
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(`mailpit ${path}: invalid JSON`);
  }
}

/**
 * True when the Mailpit API answers, false when nothing answers in time.
 * An HTTP error or a non-JSON answer throws: Mailpit is there but broken.
 */
export async function mailpitReachable(
  baseUrl = mailpitUrl(),
  timeoutMs = 3_000,
): Promise<boolean> {
  try {
    await getJson(baseUrl, '/api/v1/info', Date.now() + timeoutMs);
    return true;
  } catch (err) {
    if (err instanceof MailpitUnreachable || err instanceof DeadlineExceeded) return false;
    throw err;
  }
}

function addressed(m: Summary, address: string): boolean {
  const want = address.toLowerCase();
  return [m.To, m.Cc, m.Bcc].some((list) =>
    (list ?? []).some((a) => a.Address.toLowerCase() === want),
  );
}

/** Newest mail exactly addressed to `address`, paging through the search. */
async function findLatest(
  baseUrl: string,
  address: string,
  pageSize: number,
  deadline: number,
  since?: number,
  subject?: string,
): Promise<Summary | undefined> {
  // `addressed:` covers To, Cc, Bcc (and From); it is not exact, so filter here.
  for (let start = 0; ;) {
    const query = new URLSearchParams({
      query: `addressed:"${address}"`,
      start: String(start),
      limit: String(pageSize),
    });
    const page = await getJson<SearchPage>(baseUrl, `/api/v1/search?${query.toString()}`, deadline);
    const hit = page.messages.find(
      (m) =>
        addressed(m, address) &&
        (since === undefined || Date.parse(m.Created) >= since) &&
        (subject === undefined || m.Subject === subject),
    );
    if (hit) return hit;
    start += page.messages.length;
    if (page.messages.length === 0 || start >= page.messages_count) return undefined;
  }
}

const list = (a: Address[] | null) => (a ?? []).map((x) => x.Address);

/**
 * Latest mail sent to `address` (To, Cc or Bcc; exact, case-insensitive),
 * polling until one arrives or `timeoutMs` (all requests included) expires.
 */
export async function latestMailFor(address: string, options: WaitOptions = {}): Promise<Mail> {
  const {
    timeoutMs = 10_000,
    intervalMs = 200,
    pageSize = 50,
    baseUrl = mailpitUrl(),
    since,
    subject,
  } = options;
  const deadline = Date.now() + timeoutMs;
  try {
    for (;;) {
      const hit = await findLatest(baseUrl, address, pageSize, deadline, since, subject);
      if (hit) {
        const path = `/api/v1/message/${encodeURIComponent(hit.ID)}`;
        const m = await getJson<Message>(baseUrl, path, deadline);
        return {
          id: m.ID,
          from: m.From?.Address ?? '',
          to: list(m.To),
          cc: list(m.Cc),
          bcc: list(m.Bcc),
          subject: m.Subject,
          text: m.Text,
          html: m.HTML,
          date: m.Date,
        };
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new DeadlineExceeded();
      await new Promise((r) => setTimeout(r, Math.min(intervalMs, remaining)));
    }
  } catch (err) {
    if (err instanceof DeadlineExceeded) {
      throw new Error(`no mail for ${address} within ${timeoutMs} ms`, { cause: err });
    }
    throw err;
  }
}
