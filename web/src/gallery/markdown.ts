// SPDX-License-Identifier: GPL-3.0-or-later
// docs/ui-gallery.md, generated from the entries (entries.test.tsx keeps it
// current): the MapX UI grammar as one text for people and agents.
import { GALLERY_GROUPS } from './entry';
import { exampleSource, type RegisteredEntry } from './registry';

const bullets = (items: readonly string[]) => items.map((i) => `- ${i}`).join('\n');

/** The state ids each example renders, by `<entry id>/<example id>`. */
export type ExampleStates = ReadonlyMap<string, readonly string[]>;

function entryMarkdown(e: RegisteredEntry, states: ExampleStates): string {
  const out: string[] = [
    `### ${e.name}`,
    '',
    `File \`${e.file}\`, status **${e.status}**${e.board ? `, board ${e.board}` : ''}, live at \`/gallery#${e.id}\`.`,
    '',
    e.purpose,
    '',
    '**Use for**',
    '',
    bullets(e.use),
    '',
    '**Do not use for**',
    '',
    bullets(e.dontUse),
    '',
  ];
  if (e.variants?.length) {
    out.push('**Variants**', '', bullets(e.variants.map((v) => `\`${v.name}\`: ${v.when}`)), '');
  }
  if (e.anatomy?.length) {
    out.push('**Anatomy**', '', bullets(e.anatomy.map((a) => `${a.part}: ${a.role}`)), '');
  }
  out.push('**Accessibility**', '', bullets(e.a11y), '');
  if (e.tokens?.length) out.push(`**Tokens**: ${e.tokens.map((t) => `\`${t}\``).join(', ')}`, '');
  out.push(`**Decision**: ${e.decision.choice} _Why:_ ${e.decision.why}`, '');
  out.push(`**Exports**: ${e.exports.map((x) => `\`${x}\``).join(', ')}`, '');
  for (const ex of e.examples) {
    const code = exampleSource(e.source, ex.id);
    out.push(`**Example: ${ex.title}**${ex.note ? ` ${ex.note}` : ''}`, '');
    const ids = states.get(`${e.id}/${ex.id}`) ?? [];
    if (ids.length) out.push(`States: ${ids.map((i) => `\`${i}\``).join(', ')}`, '');
    if (code) out.push('```tsx', code, '```', '');
  }
  return out.join('\n');
}

export function galleryMarkdown(
  entries: readonly RegisteredEntry[],
  states: ExampleStates = new Map(),
): string {
  const parts = [
    '<!-- Generated from web/src/**/*.gallery.tsx by web/src/gallery/entries.test.tsx:',
    '     do not edit; change the entries and run `npm run gallery:md -w web`. -->',
    '',
    '# MapX UI Gallery',
    '',
    'The grammar of the MapX interface: every element the app may use, what it is',
    'for, when not to use it, and how it looks and behaves. Live at `/gallery`',
    '(`npm run gallery -w web`; the sun / moon button switches the theme). Rules:',
    '',
    '- Build screens only from these elements. A missing element is added to the',
    '  library (`web/src/components/`) with its gallery entry first, then used.',
    '- Never restyle an element in a feature, never copy one: one window, one action',
    '  button, one header button, one notice.',
    '- `migrating` entries name their target in the decision; `deprecated` ones are',
    '  not used in new code.',
    '',
  ];
  for (const group of GALLERY_GROUPS) {
    const inGroup = entries.filter((e) => e.group === group);
    if (inGroup.length === 0) continue;
    parts.push(`## ${group}`, '');
    for (const e of inGroup) parts.push(entryMarkdown(e, states));
  }
  return `${parts.join('\n').trimEnd()}\n`;
}
