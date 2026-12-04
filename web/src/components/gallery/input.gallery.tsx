// SPDX-License-Identifier: GPL-3.0-or-later
import { useId } from 'react';
import type * as React from 'react';

import { defineEntry } from '@/gallery/entry';
import { forced, Row, sid } from '@/gallery/parts';

import { Input } from '../ui/input';

function Field({
  label,
  state,
  hint,
  children,
}: {
  label: string;
  state: string;
  hint?: string;
  children: (ids: { id: string; hintId: string }) => React.ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="flex w-56 flex-col gap-1" {...sid(state)}>
      <label htmlFor={id} className="text-small">
        {label}
      </label>
      {children({ id, hintId })}
      {hint && (
        <p id={hintId} className="text-meta text-destructive">
          {hint}
        </p>
      )}
    </div>
  );
}

export default defineEntry({
  id: 'input',
  name: 'Input',
  group: 'Forms',
  status: 'stable',
  file: 'components/ui/input.tsx',
  board: '04',
  purpose: 'The bare text box: compact, bordered, focus ring.',
  use: [
    'Inside library fields and toolbars: a search box, a filter, a file picker.',
    'Where a label is given another way (aria-label in a toolbar).',
  ],
  dontUse: [
    'A labelled form field: use Form fields (TextField), which ties label, hint and error.',
    'A choice among many server items (users, projects, sources): use Chip picker.',
  ],
  a11y: [
    'Needs a name: a <label>, or aria-label in a toolbar.',
    'Invalid: aria-invalid with the message tied by aria-describedby.',
  ],
  tokens: ['border-border', 'bg-background', 'ring (focus)', 'destructive (invalid)'],
  decision: {
    choice: 'One field look (fieldClass): forms, toolbars and pickers share it.',
    why: 'Board 04: compact bordered inputs; the same box everywhere reads as one form language.',
  },
  exports: ['inputClass', 'Input'],
  examples: [
    {
      id: 'states',
      title: 'States',
      render: () => (
        // #region states
        <Row label="Placeholder, filled, focus, disabled, invalid, invalid with focus, file">
          <Field label="Empty" state="input/empty">
            {({ id }) => <Input id={id} placeholder="Search layers" />}
          </Field>
          <Field label="Filled" state="input/filled">
            {({ id }) => <Input id={id} defaultValue="Forest cover" />}
          </Field>
          <Field label="Focus" state="input/focus">
            {({ id }) => <Input id={id} defaultValue="Focused" {...forced('focus-visible')} />}
          </Field>
          <Field label="Disabled" state="input/disabled">
            {({ id }) => <Input id={id} disabled defaultValue="Read only" />}
          </Field>
          <Field label="Invalid" state="input/invalid" hint="Enter a number">
            {({ id, hintId }) => (
              <Input id={id} aria-invalid aria-describedby={hintId} defaultValue="abc" />
            )}
          </Field>
          <Field label="Invalid, focus" state="input/invalid-focus" hint="Enter a number">
            {({ id, hintId }) => (
              <Input
                id={id}
                aria-invalid
                aria-describedby={hintId}
                defaultValue="abc"
                {...forced('focus-visible')}
              />
            )}
          </Field>
          <Field label="File" state="input/file">
            {({ id }) => <Input id={id} type="file" />}
          </Field>
        </Row>
        // #endregion
      ),
    },
  ],
});
