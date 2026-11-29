// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';

import { axeViolations } from '@/test/axe';

import { CheckList, I18nField, TextField } from './form-fields';

function List({ initial }: { initial: string[] }) {
  const [value, setValue] = useState(initial);
  const items = ['Lakes', 'Rivers', 'Seas', 'Ice'].map((label, i) => ({ id: `i${i}`, label }));
  return (
    <CheckList
      legend="Layers"
      hint="Pick some"
      items={items}
      value={value}
      onChange={setValue}
      searchLabel="Search layers"
      searchFrom={3}
    />
  );
}

describe('CheckList', () => {
  it('lists the checked items first, filters, and keeps the order while clicking', async () => {
    render(<List initial={['i2']} />);
    const group = screen.getByRole('group', { name: 'Layers' });
    const names = () =>
      within(group)
        .getAllByRole('checkbox')
        .map((c) => c.getAttribute('id'));
    const labels = () =>
      within(group)
        .getAllByRole('checkbox')
        .map((c) => c.closest('div')?.textContent);
    expect(labels()).toEqual(['Seas', 'Ice', 'Lakes', 'Rivers']);
    const before = names();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rivers' }));
    expect(screen.getByRole('checkbox', { name: 'Rivers' })).toBeChecked();
    expect(names()).toEqual(before);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search layers' }), {
      target: { value: 'ri' },
    });
    expect(labels()).toEqual(['Rivers']);
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('has no search field when short', () => {
    render(
      <CheckList
        legend="G"
        items={[{ id: 'a', label: 'A' }]}
        value={[]}
        onChange={vi.fn()}
        searchLabel="S"
      />,
    );
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});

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

describe('CheckList errors', () => {
  it('marks its first box invalid, described by the error, for the first-error focus', () => {
    render(
      <CheckList
        legend="Countries"
        items={[
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
        ]}
        value={[]}
        onChange={vi.fn()}
        searchLabel="S"
        error="Unknown code"
      />,
    );
    const first = screen.getByRole('checkbox', { name: 'A' });
    expect(first).toHaveAttribute('aria-invalid', 'true');
    expect(first).toHaveAccessibleDescription('Unknown code');
    expect(screen.getByRole('checkbox', { name: 'B' })).not.toHaveAttribute('aria-invalid');
    expect(screen.getAllByText('Unknown code')).toHaveLength(1);
  });
});
