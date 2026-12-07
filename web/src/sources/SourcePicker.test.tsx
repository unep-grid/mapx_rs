// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';

import { axeViolations } from '@/test/axe';

import type { SourcePreview } from './preview';
import { decodeSourcePage, type SourceItem, type SourceSearch } from './search';
import { SourcePicker, SourcePickerWindow } from './SourcePicker';

const PAGE = decodeSourcePage({
  total: 3,
  next: null,
  items: [
    {
      id: 'mx_points',
      type: 'vector',
      title: { en: 'to remove' },
      geometry: ['point'],
      editor: { id: 4, email: 'ada@example.org' },
      modifiedAt: '2026-01-10T00:00:00Z',
      rows: 948,
      fields: 27,
      views: 2,
      tags: ['water'],
    },
    {
      id: 'mx_polygons',
      type: 'vector',
      title: { en: 'to remove' },
      geometry: ['polygon'],
      editor: { id: 5, email: 'lin@example.org' },
      rows: 291,
      fields: 8,
    },
    { id: 'mx_cog', type: 'cog', title: {}, bytes: 2048 },
  ],
  facets: {
    type: { vector: 2, cog: 1 },
    geometry: { point: 1, polygon: 1 },
    tag: { water: 1 },
    editor: [
      { id: 4, email: 'ada@example.org', count: 1 },
      { id: 5, email: 'lin@example.org', count: 1 },
    ],
  },
});

const settle = () => act(() => vi.advanceTimersByTimeAsync(250));

function Field({
  search,
  preview,
  initial = null,
}: {
  search: SourceSearch;
  preview?: SourcePreview;
  initial?: SourceItem | null;
}) {
  const [value, setValue] = useState<SourceItem | null>(initial);
  return (
    <SourcePicker
      project="P"
      label="Source layer"
      accept={['vector', 'cog']}
      exclude={['mx_self']}
      value={value}
      onChange={setValue}
      search={search}
      preview={preview}
    />
  );
}

describe('SourcePicker', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows a stored source by its title or its id, and picks another', async () => {
    const search = vi.fn<SourceSearch>(async () => PAGE);
    render(<Field search={search} initial={{ id: 'mx_old', title: {} }} />);
    const field = screen.getByRole('group', { name: 'Source layer' });
    expect(within(field).getByRole('listitem')).toHaveTextContent('mx_old');

    fireEvent.click(within(field).getByRole('button', { name: 'Choose…' }));
    await settle();
    const win = screen.getByRole('dialog', { name: 'Select source' });
    expect(search).toHaveBeenCalledWith(
      { project: 'P', accept: ['vector', 'cog'], exclude: ['mx_self'], lang: 'en' },
      { text: '', filters: {}, sort: 'title', offset: 0 },
      expect.anything(),
    );
    // Homonyms are told apart by their facts; a source without title by its id.
    expect(
      within(win)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual([
      'to removeVector · Point · ~948 rows · 27 fields',
      'to removeVector · Polygon · ~291 rows · 8 fields',
      'mx_cogRaster (COG) · 2.0 KiB',
    ]);
    // The preview of the row in hand.
    const preview = within(win).getByRole('region', { name: 'Preview' });
    expect(preview).toHaveTextContent('mx_points');
    expect(preview).toHaveTextContent('ada@example.org · Modified Jan 10, 2026 · Used by 2 views');
    expect(preview).toHaveTextContent('water');

    fireEvent.doubleClick(within(win).getAllByRole('option')[1] as HTMLElement);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(field).getByRole('listitem')).toHaveTextContent('to remove');
    expect(within(field).getByRole('listitem').querySelector('[title]')).toHaveAttribute(
      'title',
      'Vector · Polygon · ~291 rows · 8 fields',
    );
  });

  it('offers the filters its scope and the matches allow', async () => {
    const search = vi.fn<SourceSearch>(async () => PAGE);
    render(<Field search={search} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose…' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const panel = screen.getByRole('dialog', { name: 'Filters' });
    for (const name of ['Type', 'Vector geometry', 'Publisher', 'Metadata tag', 'Sort by']) {
      expect(within(panel).getByRole('combobox', { name })).toBeInTheDocument();
    }
    fireEvent.change(within(panel).getAllByLabelText('From')[1] as HTMLElement, {
      target: { value: '100' },
    });
    await settle();
    expect(search.mock.lastCall?.[1].filters).toEqual({ rows_min: '100' });
    vi.useRealTimers();
    expect(await axeViolations()).toEqual([]);
  });

  it('opens alone for a tool, and gives the source and its title', async () => {
    const search = vi.fn<SourceSearch>(async () => PAGE);
    const onPick = vi.fn();
    render(
      <SourcePickerWindow
        project="P"
        title="Edit attributes table"
        applyLabel="Open table editor"
        capability="edit"
        accept={['vector', 'tabular']}
        onPick={onPick}
        onClose={vi.fn()}
        search={search}
      />,
    );
    await settle();
    const win = screen.getByRole('dialog', { name: 'Edit attributes table' });
    expect(search.mock.lastCall?.[0]).toEqual({
      project: 'P',
      capability: 'edit',
      accept: ['vector', 'tabular'],
      lang: 'en',
    });
    fireEvent.click(within(win).getAllByRole('option')[0] as HTMLElement);
    fireEvent.click(within(win).getByRole('button', { name: 'Open table editor' }));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 'mx_points' }), 'to remove');
  });
});

// D-24: one source picker. Nothing else asks the source search or lists
// sources to choose among.
describe('SourcePicker preview', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('locates the row held a moment, not those passed over nor those without a place', async () => {
    const search = vi.fn<SourceSearch>(async () => PAGE);
    const preview = vi.fn<SourcePreview>(async (_project, id) =>
      id === 'mx_cog'
        ? { extent: [-10, -5, 10, 5], cols: 1, rows: 1, cells: [], sampled: false }
        : { extent: [1, 1, 40, 40], cols: 2, rows: 2, cells: [[1, 0, 9]], sampled: false },
    );
    render(<Field search={search} preview={preview} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose…' }));
    await settle();
    // The row is held a moment before its place is asked.
    await settle();
    const win = screen.getByRole('dialog', { name: 'Select source' });
    const region = within(win).getByRole('region', { name: 'Preview' });
    expect(preview).toHaveBeenCalledWith('P', 'mx_points', expect.anything());
    expect(
      within(region).getByRole('img', {
        name: 'Where the features of to remove are: longitude 1 to 40, latitude 1 to 40',
      }),
    ).toBeInTheDocument();

    // Passed over with the arrows: only the row where one stops is asked.
    const box = within(win).getByRole('combobox');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(within(region).queryByRole('img')).toBeNull();
    await settle();
    expect(preview.mock.calls.map((c) => c[1])).toEqual(['mx_points', 'mx_cog']);
    expect(
      within(region).getByRole('img', {
        name: 'Extent of mx_cog: longitude -10 to 10, latitude -5 to 5',
      }),
    ).toBeInTheDocument();
  });

  it('shows the facts alone when the place cannot be read', async () => {
    const search = vi.fn<SourceSearch>(async () => PAGE);
    const preview = vi.fn<SourcePreview>(async () => {
      throw new Error('source preview: 404');
    });
    render(<Field search={search} preview={preview} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose…' }));
    await settle();
    // The row is held a moment before its place is asked.
    await settle();
    const region = screen.getByRole('region', { name: 'Preview' });
    expect(preview).toHaveBeenCalledTimes(1);
    expect(within(region).queryByRole('img')).toBeNull();
    expect(region).toHaveTextContent('mx_points');
  });
});

describe('the one source picker', () => {
  const src = path.resolve(import.meta.dirname, '..');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? files(path.join(dir, e.name))
        : /\.tsx?$/.test(e.name) && !/\.(test|gallery)\.tsx?$/.test(e.name)
          ? [path.join(dir, e.name)]
          : [],
    );
  const allowed = new Set([
    'sources/search.ts',
    'sources/preview.ts',
    'sources/SourcePicker.tsx',
    'views/edit.ts',
  ]);

  it('is the only code that searches sources', () => {
    const others = files(src)
      .map((f) => path.relative(src, f))
      .filter((f) => !allowed.has(f))
      .filter((f) =>
        /sources\/search['`"?]|createSourceSearch|searchSources|useSourceResolver|createSourcePreview|previewSource/.test(
          readFileSync(path.join(src, f), 'utf8'),
        ),
      );
    expect(others).toEqual([]);
  });
});
