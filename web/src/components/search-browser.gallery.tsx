// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';

import { SearchBrowser } from './search-browser';
import { type MockSource, mockResolver } from '@/gallery/search-mock';

const frame = cn(cardClass, 'flex h-[26rem] max-w-xl flex-col overflow-hidden');

function SingleSample() {
  // #region single
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <div className={frame} {...sid('search-browser/single')}>
      <SearchBrowser
        resolver={mockResolver}
        label="Sources"
        placeholder="Search sources…"
        selected={selected}
        onPick={(s) => setSelected([s.id])}
      />
    </div>
  );
  // #endregion
}

function PreviewSample() {
  // #region preview
  const [selected, setSelected] = useState<string[]>([]);
  const preview = (s: MockSource) => (
    <div className="flex flex-col">
      <span className="text-control text-foreground">{s.title}</span>
      <span className="text-meta text-muted-foreground">
        {[s.type, s.geometry].filter(Boolean).join(' · ')}
      </span>
      <span className="text-meta text-muted-foreground">
        {s.editor} · Modified {s.modified} · ~{s.rows} rows
      </span>
    </div>
  );
  return (
    <div className={frame} {...sid('search-browser/preview')}>
      <SearchBrowser
        multiple
        resolver={{ ...mockResolver, preview }}
        label="Sources to join"
        selected={selected}
        onPick={(s) =>
          setSelected((now) =>
            now.includes(s.id) ? now.filter((i) => i !== s.id) : [...now, s.id],
          )
        }
      />
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'search-browser',
  name: 'Search browser',
  group: 'Forms',
  status: 'stable',
  file: 'components/search-browser.tsx',
  purpose:
    'The one search engine of MapX pickers: search box, filters and sort, preview, count and rich rows, read page by page from the server through a resolver.',
  use: [
    'Choosing among hundreds or thousands of items that need facts to be told apart: sources (type, geometry, size, date, editor), users, attributes with their statistics.',
    'Through SearchPicker in a form; alone as the body of a window that browses (an explorer).',
  ],
  dontUse: [
    'A short local list (attributes of one source, countries): use SearchSelect.',
    'A new browser for one entity: write a resolver; never copy or restyle this component (D-24).',
    'Projects: they keep their own picker.',
  ],
  anatomy: [
    {
      part: 'Search box',
      role: 'Combobox that owns the list; asks the resolver 200 ms after the last key, a newer question aborts the former.',
    },
    {
      part: 'Filters button',
      role: 'Popover with the filters of the resolver (a choice with counts from the facets, or a range of dates or numbers), the sort and Clear filters; pressed when a filter is on.',
    },
    {
      part: 'Preview',
      role: 'What the resolver shows of the row in hand (keyboard or last click): a thumbnail, its editor, its size.',
    },
    {
      part: 'Count',
      role: 'Status line: "n of N", searching, no match, or a failure with Try again.',
    },
    { part: 'Rows', role: 'Icon, title and one line of facts; a check marks the chosen ones.' },
    { part: 'Show more', role: 'Reads the next page into the same list.' },
  ],
  variants: [
    {
      name: 'single',
      when: 'One choice: a click or Enter chooses, a double click chooses and confirms (onConfirm).',
    },
    { name: 'multiple', when: 'Several: a click or Enter toggles a row (aria-multiselectable).' },
  ],
  a11y: [
    'ARIA 1.2 combobox with its listbox always shown; ArrowDown, ArrowUp move the row in hand (aria-activedescendant), Enter picks it.',
    'The count is a live status; the list is aria-busy while a question is pending.',
    'Chosen rows carry aria-selected and a check, not colour alone.',
  ],
  tokens: [
    'border-border',
    'bg-background',
    'accent (row in hand)',
    'ring',
    'muted-foreground (facts)',
  ],
  decision: {
    choice:
      'One generic browser fed by resolvers, instead of one picker per entity or a richer SearchSelect dropdown.',
    why: 'Legacy was converting every select to a search module; a dropdown has no room for filters, preview and pages, and each copy drifted (two source pickers, two routes).',
  },
  exports: [
    'SearchRow',
    'SearchFilter',
    'SearchRequest',
    'SearchPage',
    'SearchResolver',
    'SearchBrowserProps',
    'SearchBrowser',
  ],
  examples: [
    {
      id: 'single',
      title: 'One choice among 43 sources (three homonyms "to remove")',
      note: 'A mock resolver stands for the server: filters with counts, a date range, two sorts, pages of 10.',
      render: () => <SingleSample />,
    },
    {
      id: 'preview',
      title: 'Several choices, with a preview of the row in hand',
      render: () => <PreviewSample />,
    },
  ],
});
