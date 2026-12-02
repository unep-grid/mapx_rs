// SPDX-License-Identifier: GPL-3.0-or-later
import { Copy, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import { Input } from './ui/input';
import { SortableList } from './sortable-list';

function Example() {
  // #region rules
  const [items, setItems] = useState([
    { id: 'a', label: 'Forest' },
    { id: 'b', label: 'Grassland' },
    { id: 'c', label: 'Water' },
    { id: 'd', label: 'Urban' },
  ]);
  return (
    <div className="max-w-md" {...sid('sortable-list/rows')}>
      <SortableList
        aria-label="Rules"
        items={items}
        getKey={(i) => i.id}
        itemLabel={(i, n) => `Rule ${n + 1}, ${i.label}`}
        onMove={(from, to) =>
          setItems((list) => {
            const next = [...list];
            const [moved] = next.splice(from, 1);
            if (moved) next.splice(to, 0, moved);
            return next;
          })
        }
        actions={(item, index) => [
          {
            id: 'duplicate',
            label: 'Duplicate',
            icon: Copy,
            onSelect: () =>
              setItems((list) => [
                ...list.slice(0, index + 1),
                { ...item, id: `${item.id}+` },
                ...list.slice(index + 1),
              ]),
          },
          {
            id: 'delete',
            label: 'Delete',
            icon: Trash2,
            destructive: true,
            onSelect: () => setItems((list) => list.filter((i) => i.id !== item.id)),
          },
        ]}>
        {(item, index) => (
          <Input
            aria-label={`Label of rule ${index + 1}`}
            value={item.label}
            onChange={(e) =>
              setItems((list) =>
                list.map((i) => (i.id === item.id ? { ...i, label: e.target.value } : i)),
              )
            }
          />
        )}
      </SortableList>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'sortable-list',
  name: 'Sortable list',
  group: 'Layout',
  status: 'stable',
  file: 'components/sortable-list.tsx',
  purpose: 'An ordered list of editable rows, moved by a drag handle, the keyboard or a row menu.',
  use: [
    'Style rules, story steps, dashboard widgets: any order the user decides.',
    'RowMenu alone: a fixed row in line with sortable ones (the missing-value rule).',
  ],
  dontUse: ['The views list (its own grouped drag and drop).', 'A fixed order: a plain list.'],
  anatomy: [
    {
      part: 'Handle',
      role: 'Grip at the start: drag with the pointer, or Arrow up / down when focused.',
    },
    { part: 'Content', role: "The row's fields." },
    { part: 'Menu', role: 'Move up, Move down, then the row actions (duplicate, delete).' },
  ],
  a11y: [
    'The handle is a button named "Move …"; Arrow up and down move the row and keep the focus on it.',
    'Every move is announced in a polite live region ("Rule 2, Forest: position 3 of 4").',
    'The menu offers the same moves without dragging (WCAG 2.5.7).',
  ],
  tokens: [
    'surface-faded (row hover)',
    'muted-foreground (handle, menu)',
    'ring (drop line, focus)',
  ],
  decision: {
    choice: 'Handle and menu, quiet until hovered; no up / down / delete button strip per row.',
    why: 'Fewer buttons and lines: the rows show their content, actions appear on demand.',
  },
  exports: ['RowAction', 'SortableListProps', 'gapAt', 'indexForGap', 'SortableList', 'RowMenu'],
  examples: [{ id: 'rules', title: 'Rows with a handle and a menu', render: () => <Example /> }],
});
