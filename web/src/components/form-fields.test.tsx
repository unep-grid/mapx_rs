// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';

import { I18nField, TextField } from './form-fields';

describe('I18nField', () => {
  it('shows English and the texts present, folds the empty languages, and keeps other tags', () => {
    const onChange = vi.fn();
    render(
      <I18nField
        label="Title"
        field="title"
        values={{ en: 'Lake', it: 'Lago' }}
        onChange={onChange}
        error={(f) => (f === 'title.en' ? 'Required' : undefined)}
        required
      />,
    );
    const en = screen.getByLabelText('Title (English)');
    expect(en).toBeRequired();
    expect(en).toHaveAttribute('aria-invalid', 'true');
    expect(en).toHaveAccessibleDescription('Required');
    expect(screen.getByLabelText('Title (it)')).toHaveValue('Lago');
    fireEvent.change(en, { target: { value: 'Lakes' } });
    expect(onChange).toHaveBeenCalledWith({ en: 'Lakes', it: 'Lago' });
    expect(screen.getByText('Title: Other languages')).toBeInTheDocument();
  });
});

describe('TextField', () => {
  it('ties its hint and error to the field', () => {
    render(<TextField label="URL" value="" onChange={vi.fn()} hint="https only" error="Bad URL" />);
    expect(screen.getByLabelText('URL')).toHaveAccessibleDescription('https only Bad URL');
  });
});
