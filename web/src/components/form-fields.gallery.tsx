// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';

import {
  CheckRow,
  FieldError,
  FormSection,
  I18nField,
  SelectField,
  SliderField,
  SwitchRow,
  TextField,
} from './form-fields';

function FormExample() {
  // #region form
  const [title, setTitle] = useState<Record<string, string>>({ en: 'Forest cover 2020' });
  const [abstract, setAbstract] = useState('');
  const [type, setType] = useState('vt');
  const [publicView, setPublicView] = useState(false);
  const [live, setLive] = useState(true);
  const [azimuth, setAzimuth] = useState(315);
  return (
    <form noValidate className="flex max-w-lg flex-col gap-5" onSubmit={(e) => e.preventDefault()}>
      <I18nField
        label="View title"
        field="title"
        values={title}
        onChange={setTitle}
        error={() => undefined}
        required
      />
      <TextField
        label="View abstract (English)"
        value={abstract}
        onChange={setAbstract}
        multiline
        hint="Shown under the title in the view card."
      />
      <SelectField
        label="View type"
        value={type}
        onChange={setType}
        options={[
          { value: 'vt', label: 'Vector' },
          { value: 'rt', label: 'External raster' },
        ]}
      />
      <CheckRow label="Public view" checked={publicView} onChange={setPublicView} />
      <SwitchRow
        label="Live preview"
        hint="Changes show on the map at once."
        checked={live}
        onChange={setLive}
      />
      <SliderField
        label="Light from"
        value={azimuth}
        onChange={setAzimuth}
        min={0}
        max={360}
        step={5}
        format={(v) => `${v}°`}
        hint="Degrees clockwise from north."
      />
    </form>
  );
  // #endregion
}

export default defineEntry({
  id: 'form-fields',
  name: 'Form fields',
  group: 'Forms',
  status: 'stable',
  file: 'components/form-fields.tsx',
  board: '08',
  purpose: 'Long forms as one column of labelled fields, each tied to its hint and its error.',
  use: [
    'Every form in a window or dialog: view editor, project settings, create view.',
    'Texts in several languages: I18nField (English and the interface language, others folded).',
  ],
  dontUse: [
    'Many or server-side choices (users, projects, sources): use Chip picker.',
    'A bare box in a toolbar: use Input.',
  ],
  anatomy: [
    { part: 'FormSection', role: 'A titled group of fields on a quiet card.' },
    {
      part: 'TextField / SelectField',
      role: 'Label above, control, hint, error; multiline for long text.',
    },
    {
      part: 'CheckRow / CheckList',
      role: 'One checkbox row; a short fixed list of checkboxes, checked first.',
    },
    {
      part: 'SwitchRow',
      role: 'A setting that applies at once (live preview, map option): label and hint, switch at the end.',
    },
    { part: 'FieldError', role: 'The error line under a field, tied by aria-describedby.' },
  ],
  a11y: [
    'Label, hint and error tied with htmlFor and aria-describedby; invalid fields carry aria-invalid.',
    'Fields 20 px apart in windows (gap-5).',
  ],
  tokens: ['text-small (label)', 'muted-foreground (label, hint)', 'destructive (error)'],
  decision: {
    choice: 'All forms use these fields; errors only through FieldError.',
    why: 'Inline error and hint paragraphs were copied in 13 places with slight differences.',
  },
  exports: [
    'FormSection',
    'FieldError',
    'TextFieldProps',
    'TextField',
    'SelectFieldOption',
    'SelectField',
    'CheckRow',
    'SwitchRow',
    'SliderField',
    'I18nField',
  ],
  examples: [
    { id: 'form', title: 'A view form', render: () => <FormExample /> },
    {
      id: 'section',
      title: 'Section and error',
      render: () => (
        // #region section
        <FormSection title="Source">
          <TextField
            label="Source layer"
            value=""
            onChange={() => {}}
            error="Choose a source layer."
          />
          <FieldError message="Saved errors are listed here too." />
        </FormSection>
        // #endregion
      ),
    },
  ],
});
