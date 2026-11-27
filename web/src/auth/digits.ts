// SPDX-License-Identifier: GPL-3.0-or-later

/** Digits typed on Arabic-Indic, Persian or Bengali keyboards, as ASCII; anything else dropped. */
export function asciiDigits(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    if (c >= 0x30 && c <= 0x39) out += ch;
    else if (c >= 0x660 && c <= 0x669) out += String(c - 0x660);
    else if (c >= 0x6f0 && c <= 0x6f9) out += String(c - 0x6f0);
    else if (c >= 0x9e6 && c <= 0x9ef) out += String(c - 0x9e6);
  }
  return out;
}
