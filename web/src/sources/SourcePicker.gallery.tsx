// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import type { SourcePreview } from './preview';
import {
  SOURCE_SORTS,
  type SourceFacets,
  type SourceGeometry,
  type SourceItem,
  type SourceSearch,
  type SourceSort,
  type SourceType,
} from './search';
import { SourcePicker, SourcePickerWindow } from './SourcePicker';

// A server of the gallery: the sources of a project, searched as the route
// does (scope of the caller first, then the filters of the user).
const KINDS: readonly [SourceType, SourceGeometry | null][] = [
  ['vector', 'polygon'],
  ['vector', 'point'],
  ['tabular', null],
  ['vector', 'line'],
  ['cog', null],
  ['pmtiles', null],
  ['external', null],
];
const PEOPLE = [
  { id: 4, email: 'ada@example.org' },
  { id: 5, email: 'lin@example.org' },
];
const item = (
  id: string,
  title: string,
  type: SourceType,
  kind: SourceGeometry | null,
  i: number,
): SourceItem => {
  const rows = type === 'vector' || type === 'tabular';
  return {
    id,
    title: { en: title },
    type,
    geometry: kind ? [kind] : [],
    editor: PEOPLE[i % 2] ?? null,
    modifiedAt: `2026-${String((i % 12) + 1).padStart(2, '0')}-10T00:00:00Z`,
    rows: rows ? (i + 1) * 97 : null,
    fields: rows ? (i % 9) + 3 : null,
    bytes: type === 'cog' || type === 'pmtiles' ? (i + 1) * 3_500_000 : null,
    views: i % 4,
    tags: i % 3 ? ['water'] : ['land', 'admin'],
    editable: rows,
  };
};
const SOURCES: SourceItem[] = [
  // Three homonyms: only their facts tell them apart.
  item('mx_to_remove_1', 'to remove', 'vector', 'polygon', 0),
  item('mx_to_remove_2', 'to remove', 'vector', 'point', 1),
  item('mx_to_remove_3', 'to remove', 'tabular', null, 2),
  ...Array.from({ length: 39 }, (_, i) => {
    const [type, kind] = KINDS[i % KINDS.length] ?? (['vector', 'polygon'] as const);
    const n = String(i + 1).padStart(2, '0');
    return item(`mx_layer_${n}`, `Layer ${n}`, type, kind, i + 3);
  }),
];

const tally = (values: string[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
};

const mockSearch: SourceSearch = async (scope, request) => {
  await new Promise((r) => setTimeout(r, 150));
  const f = request.filters;
  const text = request.text.toLowerCase();
  const has = <V,>(list: readonly V[] | undefined, v: V) => !list?.length || list.includes(v);
  const found = SOURCES.filter(
    (s) =>
      has(scope.accept, s.type) &&
      (!scope.geometry?.length || s.geometry?.some((g) => scope.geometry?.includes(g))) &&
      (scope.capability !== 'edit' || s.editable) &&
      !scope.exclude?.includes(s.id) &&
      (!text || `${s.id} ${s.title.en} ${s.tags?.join(' ')}`.toLowerCase().includes(text)) &&
      (!f.type || s.type === f.type) &&
      (!f.geometry || s.geometry?.includes(f.geometry as SourceGeometry)) &&
      (!f.editor || String(s.editor?.id) === f.editor) &&
      (!f.tag || s.tags?.includes(f.tag)) &&
      (!f.rows_min || (s.rows ?? -1) >= Number(f.rows_min)) &&
      (!f.rows_max || (s.rows ?? Infinity) <= Number(f.rows_max)),
  );
  const { sort } = SOURCE_SORTS[(request.sort as SourceSort) || 'title'] ?? SOURCE_SORTS.title;
  found.sort((a, b) =>
    sort === 'rows'
      ? (b.rows ?? -1) - (a.rows ?? -1)
      : sort === 'modified'
        ? (b.modifiedAt ?? '').localeCompare(a.modifiedAt ?? '')
        : (a.title.en ?? '').localeCompare(b.title.en ?? ''),
  );
  const facets: SourceFacets = {
    type: tally(found.flatMap((s) => (s.type ? [s.type] : []))),
    geometry: tally(found.flatMap((s) => s.geometry ?? [])),
    tag: tally(found.flatMap((s) => s.tags ?? [])),
    editor: PEOPLE.map((p) => ({
      ...p,
      count: found.filter((s) => s.editor?.id === p.id).length,
    })).filter((p) => p.count),
  };
  const end = request.offset + 10;
  return {
    items: found.slice(request.offset, end),
    total: found.length,
    next: end < found.length ? end : null,
    facets,
  };
};

/** Each source somewhere else on Earth, denser on one side. */
const mockPreview: SourcePreview = async (_project, id) => {
  await new Promise((r) => setTimeout(r, 150));
  const i = Math.max(
    0,
    SOURCES.findIndex((s) => s.id === id),
  );
  const west = -170 + ((i * 47) % 300);
  const south = -55 + ((i * 29) % 100);
  const extent: [number, number, number, number] = [west, south, west + 40, south + 25];
  const hosted = SOURCES[i]?.type === 'cog' || SOURCES[i]?.type === 'pmtiles';
  const cells = Array.from({ length: 16 * 10 }, (_, k) => {
    const [col, row] = [k % 16, Math.floor(k / 16)];
    return [col, row, Math.round(300 * Math.exp(-(((col - row - (i % 5)) / 3) ** 2)))] as const;
  }).filter((c) => c[2] > 2);
  return { extent, cols: 16, rows: 10, cells: hosted ? [] : cells, sampled: false };
};

function LayerSample() {
  // #region layer
  const [value, setValue] = useState<SourceItem | null>(null);
  return (
    <div className="max-w-md" {...sid('source-picker/layer')}>
      <SourcePicker
        project="MX-GALLERY"
        label="Source layer"
        accept={['vector']}
        value={value}
        onChange={setValue}
        search={mockSearch}
        preview={mockPreview}
      />
    </div>
  );
  // #endregion
}

function MaskSample() {
  // #region mask
  const [value, setValue] = useState<SourceItem | null>(SOURCES[0] ?? null);
  return (
    <div className="max-w-md" {...sid('source-picker/mask')}>
      <SourcePicker
        project="MX-GALLERY"
        label="Mask layer"
        geometry={['polygon']}
        exclude={['mx_layer_01']}
        value={value}
        onChange={setValue}
        hint="Polygons only; the layer of the view is left out."
        search={mockSearch}
        preview={mockPreview}
      />
    </div>
  );
  // #endregion
}

function AnySample() {
  // #region any
  const [value, setValue] = useState<SourceItem | null>(null);
  return (
    <div className="max-w-md" {...sid('source-picker/any')}>
      <SourcePicker
        project="MX-GALLERY"
        label="Source"
        value={value}
        onChange={setValue}
        search={mockSearch}
        preview={mockPreview}
      />
    </div>
  );
  // #endregion
}

function ToolSample() {
  // #region tool
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState('');
  return (
    <div className="flex items-center gap-3" {...sid('source-picker/tool')}>
      <Button type="button" onClick={() => setOpen(true)}>
        Edit vector source
      </Button>
      <span className="text-small text-muted-foreground">{opened}</span>
      {open && (
        <SourcePickerWindow
          project="MX-GALLERY"
          title="Edit vector source"
          applyLabel="Open table editor"
          capability="edit"
          accept={['vector', 'tabular']}
          onClose={() => setOpen(false)}
          onPick={(source, title) => {
            setOpened(`Opened: ${title} (${source.id})`);
            setOpen(false);
          }}
          search={mockSearch}
          preview={mockPreview}
        />
      )}
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'source-picker',
  name: 'Source picker',
  group: 'Forms',
  status: 'stable',
  file: 'sources/SourcePicker.tsx',
  purpose:
    'The one way to choose a source of a project, wherever it is asked: a SearchPicker (or a SearchWindow, for a tool) over the source search of the server.',
  use: [
    'Every choice of a source: the layer and the mask of a vector view, the metadata of a raster or code view, the table to edit, the sources of a join.',
    'The caller fixes the scope (types, geometry, capability, ids left out); the user filters inside it.',
  ],
  dontUse: [
    'A SearchSelect or a list of sources wired by hand: a test forbids the source search outside this picker.',
    'Attributes of a source (a few dozen, local): SearchSelect.',
    'Projects: they keep their own list.',
  ],
  anatomy: [
    {
      part: 'Row',
      role: 'Icon of the type, title (or id), then the facts that tell homonyms apart: type, geometry, ~rows, fields, size of a hosted file.',
    },
    {
      part: 'Filters',
      role: 'Only those the scope leaves open and the matches fill: type, vector geometry, publisher, metadata tag, modified between, rows between; sort by title, date or size.',
    },
    {
      part: 'Preview',
      role: 'The row in hand: where it is (Coverage thumbnail: features counted on a grid, or the extent of a hosted file; asked once the row is held a moment), id, publisher (members only), date, number of views that use it, tags.',
    },
  ],
  variants: [
    { name: 'SourcePicker', when: 'A field of a form: the chosen source as a chip.' },
    {
      name: 'SourcePickerWindow',
      when: 'A tool that starts by a source (toolbox): the window alone, its button named by the tool.',
    },
  ],
  a11y: [
    'Those of SearchPicker and SearchBrowser: labelled group, combobox and listbox, focus given back to the button.',
    'Type and geometry are said in the text of the row, never by the icon alone.',
  ],
  tokens: ['Those of Picker field and Search browser; nothing of its own.'],
  decision: {
    choice: 'One picker and one route (`sources/search`) for every caller (D-24).',
    why: 'Two pickers and two routes had drifted apart: no type, no geometry, no filter, homonyms impossible to tell apart. A change here now shows everywhere.',
  },
  exports: [],
  examples: [
    { id: 'layer', title: 'Layer of a vector view: vectors only', render: () => <LayerSample /> },
    {
      id: 'mask',
      title: 'Mask: polygons only, one source left out',
      render: () => <MaskSample />,
    },
    { id: 'any', title: 'Every type: vector, table, PMTiles, COG', render: () => <AnySample /> },
    {
      id: 'tool',
      title: 'Toolbox: tables the caller edits, in a window without a field',
      render: () => <ToolSample />,
    },
  ],
});
