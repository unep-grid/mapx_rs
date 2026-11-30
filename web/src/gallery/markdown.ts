// SPDX-License-Identifier: GPL-3.0-or-later
// docs/ui-gallery.md, generated from the entries (entries.test.ts keeps it
// current): the MapX UI grammar as one text for people and agents.
import { GALLERY_GROUPS } from './entry';
import { exampleSource, type RegisteredEntry } from './registry';

const bullets = (items: readonly string[]) => items.map((i) => `- ${i}`).join('\n');

function entryMarkdown(e: RegisteredEntry): string {
  const out: string[] = [
    `### ${e.name}`,
    '',
    `\`${e.file}\` · status: **${e.status}**${e.board ? ` · board ${e.board}` : ''} · gallery: \`/gallery#${e.id}\``,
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
    if (code) out.push('```tsx', code, '```', '');
  }
  return out.join('\n');
}

export function galleryMarkdown(entries: readonly RegisteredEntry[]): string {
  const parts = [
    '<!-- Generated from web/src/**/*.gallery.tsx by web/src/gallery/entries.test.ts:',
    '     do not edit; change the entries and run `npm run gallery:md`. -->',
    '',
    '# MapX UI Gallery',
    '',
    'The grammar of the MapX interface: every element the app may use, what it is',
    'for, when not to use it, and how it looks and behaves. Live, in both themes, at',
    '`/gallery` (`npm run dev -w web`). Rules:',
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
    for (const e of inGroup) parts.push(entryMarkdown(e));
  }
  return `${parts.join('\n').trimEnd()}\n`;
}
