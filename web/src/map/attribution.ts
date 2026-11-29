// SPDX-License-Identifier: GPL-3.0-or-later
// The attribution line (board 05): MapX first, then each source's credit as
// declared in the style. Style attributions are `<a href='…'>text</a>`
// strings; they are parsed into text and link, never injected as HTML.
import type { StyleSpecification } from 'maplibre-gl';

export interface Credit {
  text: string;
  href: string | null;
}

export const MAPX_CREDIT: Credit = { text: '© UNEP/GRID MapX', href: 'https://www.mapx.org' };

const ANCHOR = /^\s*<a\s+href=(['"])(https:\/\/[^'"<>]+)\1\s*>([^<>]+)<\/a>\s*$/i;

export function parseCredit(raw: string): Credit | null {
  const m = ANCHOR.exec(raw);
  if (m?.[2] && m[3]) return { text: m[3].trim(), href: m[2] };
  const text = raw.replace(/<[^>]*>/g, '').trim();
  return text ? { text, href: null } : null;
}

/** Credits of the sources shown by default (satellite only when switched on). */
export function attributionsOf(
  style: StyleSpecification,
  opts: { satellite?: boolean } = {},
): Credit[] {
  const out: Credit[] = [MAPX_CREDIT];
  for (const [id, src] of Object.entries(style.sources)) {
    if (id === 'satellite' && !opts.satellite) continue;
    const raw = 'attribution' in src ? src.attribution : undefined;
    const credit = typeof raw === 'string' ? parseCredit(raw) : null;
    if (credit && !out.some((c) => c.text === credit.text)) out.push(credit);
  }
  return out;
}
