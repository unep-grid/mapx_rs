// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import { SectionedBody } from './section-nav';
import { Button } from './ui/button';

function Example() {
  // #region sections
  const lorem = (n: number) =>
    Array.from({ length: n }, (_, i) => (
      <p key={i} className="text-body text-muted-foreground">
        Field {i + 1}
      </p>
    ));
  return (
    <div
      className="flex h-96 max-w-2xl overflow-hidden rounded-lg bg-background shadow-sm"
      {...sid('section-nav/body')}>
      <SectionedBody
        aria-label="Sections of the style"
        sections={[
          {
            id: 'g-rules',
            label: 'Rules',
            aside: 4,
            actions: <Button>Auto style…</Button>,
            children: lorem(6),
          },
          {
            id: 'g-nulls',
            label: 'Missing values',
            hint: 'Features without a value.',
            children: lorem(4),
          },
          { id: 'g-legend', label: 'Legend', children: lorem(2) },
          { id: 'g-zoom', label: 'Zoom', children: lorem(3) },
        ]}
      />
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'section-nav',
  name: 'Sectioned body',
  group: 'Windows',
  status: 'stable',
  file: 'components/section-nav.tsx',
  purpose:
    'A long editor as one scroll of titled sections, with a rail that shows and jumps to them.',
  use: ['Editor windows with several parts read together: the style editor.'],
  dontUse: [
    'Parts that are never read together: separate windows.',
    'The side panel: its soft tabs (Tabs).',
  ],
  anatomy: [
    {
      part: 'Rail',
      role: 'Section links, the current one marked; a row of links in narrow windows.',
    },
    { part: 'Section', role: 'Title, optional actions on its right, optional hint, content.' },
  ],
  a11y: [
    'The rail is a named navigation; the current link has aria-current="location".',
    'A link scrolls to its section and moves focus to its title.',
    'Sections are regions named by their titles.',
  ],
  tokens: ['accent (current, hover)', 'muted-foreground (links)', 'ring (focus)'],
  decision: {
    choice:
      'One scroll with a rail, not tabs: separation by space and titles, not boxes and lines.',
    why: 'Legacy read the style as one page; the rail keeps that overview and quick jumps.',
  },
  exports: ['Section', 'SectionedBodyProps', 'SectionedBody'],
  examples: [
    { id: 'sections', title: 'Four sections in a window body', render: () => <Example /> },
  ],
});
