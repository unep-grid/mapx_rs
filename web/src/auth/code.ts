// SPDX-License-Identifier: GPL-3.0-or-later
// The single-use code as typed (docs/auth.md): 15 Crockford base32 symbols
// shown as XXX-XXX-XXX-XXX-XXX. The API reads it the same lenient way; this
// only keeps the field tidy while typing or pasting.

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SYMBOLS = 15;
const GROUP = 3;
/** Length of a complete code with its dashes. */
export const CODE_INPUT_LENGTH = SYMBOLS + SYMBOLS / GROUP - 1;

/** ASCII for the digits of the interface numeral systems (Arabic-Indic, Persian, Bengali). */
function asciiDigit(c: number): string | null {
  for (const zero of [0x660, 0x6f0, 0x9e6]) if (c >= zero && c <= zero + 9) return String(c - zero);
  return null;
}

/** The typed text as a grouped code: case and look-alikes folded (O→0, I/L→1), other signs dropped. */
export function formatCode(raw: string): string {
  let symbols = '';
  for (const ch of raw) {
    const s = (asciiDigit(ch.codePointAt(0) ?? 0) ?? ch.toUpperCase())
      .replace('O', '0')
      .replace(/[IL]/, '1');
    if (ALPHABET.includes(s) && s.length === 1) symbols += s;
    if (symbols.length === SYMBOLS) break;
  }
  return symbols.match(new RegExp(`.{1,${GROUP}}`, 'g'))?.join('-') ?? '';
}
