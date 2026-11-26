// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// Components use design tokens only (docs/design.md, "Components"): no colour
// literal, no Tailwind palette class, no alpha blend of a colour utility and
// no `dark:` variant (tokens switch with the theme on their own).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const src = path.resolve(import.meta.dirname, '..');
/** Directories whose components must be token-only. */
const scanned = ['components', 'gallery'];

const PALETTE =
  'slate|gray|grey|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const COLOUR_UTILITY =
  'bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|decoration|divide|placeholder|caret|accent|shadow';
// CSS named colours (CSS Color 4), minus transparent and currentcolor.
const NAMED =
  'aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkgrey|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkslategrey|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dimgrey|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|grey|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightgrey|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightslategrey|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|slategrey|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen';
/** Text sizes may take a line-height modifier (`text-sm/6`); that is not a colour. */
const TEXT_SIZE = 'xs|sm|base|lg|[0-9]?xl|meta|small|body|title';

const rules: { name: string; re: RegExp }[] = [
  { name: 'hex colour', re: /(?<![\w&])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i },
  { name: 'colour function', re: /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\(/i },
  { name: 'Tailwind palette class', re: new RegExp(`\\b(?:${COLOUR_UTILITY})-(?:(?:${PALETTE})-\\d{2,3}|white|black)\\b`) },
  { name: 'arbitrary colour value', re: new RegExp(`\\b(?:${COLOUR_UTILITY})-\\[(?:#|[a-z-]+\\(|(?:${NAMED})\\])`, 'i') },
  {
    name: 'alpha blend of a colour utility',
    re: new RegExp(`\\b(?:${COLOUR_UTILITY})-(?!(?:${TEXT_SIZE})\\/)[a-z][\\w-]*\\/(?:\\d|\\[|\\()`),
  },
  {
    name: 'named colour in a style',
    re: new RegExp(
      `\\b(?:color|background|backgroundColor|borderColor|outlineColor|fill|stroke)\\s*:\\s*['"\`](?:${NAMED})['"\`]`,
      'i',
    ),
  },
  { name: 'dark: variant', re: /(?<![\w-])dark:[\w[]/ },
];

/** Source without comments, so licence headers and docs may mention colours. */
const stripComments = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

/** Colour literals in `code`, as `rule: match` lines. */
export function colourLiterals(code: string): string[] {
  const out: string[] = [];
  for (const line of stripComments(code).split('\n')) {
    for (const { name, re } of rules) {
      const m = re.exec(line);
      if (m) out.push(`${name}: ${m[0]}`);
    }
  }
  return out;
}

function sources(dir: string): string[] {
  const full = path.join(src, dir);
  if (!existsSync(full)) return [];
  return readdirSync(full, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => path.join(full, f));
}

describe('colour literal detector', () => {
  it.each([
    "className='bg-[#ff0000]'",
    "const c = '#fff';",
    "style={{ color: '#11b0f8' }}",
    "style={{ background: 'rgb(0 0 0)' }}",
    "'bg-[rgba(0,0,0,0.5)]'",
    "'text-[hsl(0_0%_50%)]'",
    "'border-[oklch(0.5_0.1_200)]'",
    "'bg-[color-mix(in_srgb,red,blue)]'",
    "'bg-red-500'",
    "'hover:text-neutral-700'",
    "'text-white'",
    "'border-black'",
    "'fill-sky-400'",
    "'ring-offset-gray-50'",
    "'bg-[red]'",
    "style={{ color: 'white' }}",
    "'bg-primary/90'",
    "'hover:bg-destructive/90'",
    "'ring-ring/50'",
    "'border-input/[0.3]'",
    "'dark:bg-input'",
  ])('flags %s', (sample) => {
    expect(colourLiterals(sample)).not.toEqual([]);
  });

  it.each([
    "'bg-primary text-primary-foreground hover:bg-primary-hover'",
    "'bg-background text-foreground border-input'",
    "'text-sm/6 w-1/2 translate-x-[-50%] data-[state=open]:bg-accent'",
    "'bg-scrim opacity-60 disabled:opacity-50'",
    "'fill-current text-current bg-transparent'",
    '// SPDX header, see https://ui.shadcn.com #fff bg-red-500',
    "'p-(--mx-space-inset) bg-(--mx-color-card)'",
    "href='#panel'",
    "'focus-visible:outline-ring outline-offset-2'",
  ])('accepts %s', (sample) => {
    expect(colourLiterals(sample)).toEqual([]);
  });
});

describe('components use tokens only', () => {
  const files = scanned.flatMap(sources);

  it('scans the component sources', () => {
    expect(files.some((f) => f.endsWith(path.join('ui', 'button.tsx')))).toBe(true);
  });

  it.each(files.map((f) => [path.relative(src, f), f]))('%s has no colour literal', (_name, file) => {
    expect(colourLiterals(readFileSync(file, 'utf8'))).toEqual([]);
  });
});
