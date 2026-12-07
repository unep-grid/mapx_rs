// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import { WindowBody } from './floating-window';
import { PickerField, SearchPicker, SearchWindow } from './picker-field';
import { type MockSource, MOCK_SOURCES, mockResolver } from '@/gallery/search-mock';
import { Button } from './ui/button';

function SingleSample() {
  // #region single
  const [value, setValue] = useState<MockSource[]>([]);
  return (
    <div className="max-w-md" {...sid('picker-field/single')}>
      <SearchPicker
        label="Source layer"
        windowTitle="Select source"
        searchPlaceholder="Search sources…"
        resolver={mockResolver}
        value={value}
        onChange={setValue}
        hint="Opens the source browser in its own window."
      />
    </div>
  );
  // #endregion
}

function MultipleSample() {
  // #region multiple
  const [value, setValue] = useState<MockSource[]>(MOCK_SOURCES.slice(3, 5));
  return (
    <div className="max-w-md" {...sid('picker-field/multiple')}>
      <SearchPicker
        multiple
        label="Sources to join"
        windowTitle="Select sources"
        resolver={mockResolver}
        value={value}
        onChange={setValue}
      />
    </div>
  );
  // #endregion
}

function ErrorSample() {
  // #region error
  const [value, setValue] = useState<MockSource[]>([]);
  return (
    <div className="max-w-md" {...sid('picker-field/error')}>
      <SearchPicker
        label="Mask layer"
        resolver={mockResolver}
        value={value}
        onChange={setValue}
        error={value.length ? undefined : 'Choose a polygon source'}
      />
    </div>
  );
  // #endregion
}

function WindowSample() {
  // #region window
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState('');
  return (
    <div className="flex items-center gap-3" {...sid('picker-field/window')}>
      <Button type="button" onClick={() => setOpen(true)}>
        Edit the table of…
      </Button>
      <span className="text-small text-muted-foreground">{opened}</span>
      {open && (
        <SearchWindow
          title="Edit attributes table"
          label="Sources"
          applyLabel="Open table editor"
          resolver={mockResolver}
          value={[]}
          onCancel={() => setOpen(false)}
          onApply={(items) => {
            setOpened(items[0] ? `Opened: ${items[0].title}` : '');
            setOpen(false);
          }}
        />
      )}
    </div>
  );
  // #endregion
}

function BareSample() {
  // #region bare
  const [open, setOpen] = useState(false);
  const [chips, setChips] = useState([{ id: 'epsg:4326', label: 'WGS 84', detail: 'EPSG:4326' }]);
  return (
    <div className="max-w-md" {...sid('picker-field/bare')}>
      <PickerField
        label="Projection"
        chips={chips}
        onRemove={() => setChips([])}
        windowTitle="Choose a projection"
        open={open}
        onOpenChange={setOpen}
        footer={
          <Button type="button" onClick={() => setOpen(false)}>
            Close
          </Button>
        }>
        <WindowBody>Any content: a map to draw an extent on, a tree, a calendar.</WindowBody>
      </PickerField>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'picker-field',
  name: 'Picker field',
  group: 'Forms',
  status: 'stable',
  file: 'components/picker-field.tsx',
  purpose:
    'A form field whose choice is made in its own window: the chosen as removable chips, a button that opens the window. SearchPicker is the field of a SearchBrowser.',
  use: [
    'SearchPicker: picking sources, users or other items among thousands, in any form (view editor, toolbox, joins).',
    'SearchWindow: an action that starts by choosing an item (a toolbox tool: "edit the table of…").',
    'PickerField alone: a choice that needs room (a map, a tree) and a field to show it.',
  ],
  dontUse: [
    'A choice that fits a dropdown: use Select or SearchSelect.',
    'Opening an editor: that is a window of its own, not a field.',
  ],
  anatomy: [
    { part: 'Label', role: 'Names the group (field and chips).' },
    {
      part: 'Chips',
      role: 'The chosen items, each with a Remove button; "Nothing chosen" otherwise.',
    },
    { part: 'Choose… button', role: 'Opens the window; open already, brings it to the front.' },
    {
      part: 'Window',
      role: 'A FloatingWindow drawn on the page (never clipped by the window of the form), centred, 640 × 520; Escape or Cancel leaves the choice as it was.',
    },
    {
      part: 'Select',
      role: 'SearchPicker: applies the choice made in the window; a double click on a row does both.',
    },
  ],
  variants: [
    { name: 'single', when: 'One item: Select is off until a row is chosen.' },
    {
      name: 'multiple',
      when: 'Several: Select shows their count; an empty choice clears the field.',
    },
  ],
  a11y: [
    'The field is a labelled group; hint and error are tied by aria-describedby.',
    'The button says it opens a dialog (aria-haspopup, aria-expanded); the search box takes the focus; closing gives it back to the button.',
    'Chips are a named list; each Remove button names its item.',
  ],
  tokens: [
    'border-border',
    'bg-background (field)',
    'muted (chips)',
    'destructive (error)',
    'ring',
  ],
  decision: {
    choice: 'The choice is made in a window, the field only shows it.',
    why: 'Every large reading opens in its own window (docs/design.md); filters, preview and pages do not fit in a dropdown inside a form.',
  },
  exports: [
    'PickerChip',
    'PickerFieldProps',
    'PickerField',
    'SearchChoiceProps',
    'SearchWindowProps',
    'SearchWindow',
    'SearchPickerProps',
    'SearchPicker',
  ],
  examples: [
    { id: 'single', title: 'One source', render: () => <SingleSample /> },
    { id: 'multiple', title: 'Several sources', render: () => <MultipleSample /> },
    { id: 'error', title: 'Required and empty', render: () => <ErrorSample /> },
    {
      id: 'window',
      title: 'SearchWindow: a tool that starts by a choice, without a field',
      render: () => <WindowSample />,
    },
    {
      id: 'bare',
      title: 'PickerField with any window content',
      render: () => <BareSample />,
    },
  ],
});
