// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import { DataTable, type DataTableColumn } from './data-table';

interface SampleRow {
  gid: string;
  pai_soc_ob: number;
  code: string;
  old_code: string;
  parties: string;
  license: string;
}

const COLUMNS: readonly DataTableColumn<SampleRow>[] = [
  { id: 'pai_soc_ob', header: 'pai_soc_ob', accessor: (r) => r.pai_soc_ob, align: 'end' },
  { id: 'code', header: 'code', accessor: (r) => r.code },
  { id: 'old_code', header: 'old_code', accessor: (r) => r.old_code },
  { id: 'parties', header: 'parties', accessor: (r) => r.parties },
  { id: 'license', header: 'license', accessor: (r) => r.license },
];

const ROWS: readonly SampleRow[] = [
  {
    gid: '1',
    pai_soc_ob: 0,
    code: 'ZEA-298',
    old_code: '{}',
    parties: "Zone d'Exploitation Artisanale Instituée",
    license: 'ZEA',
  },
  {
    gid: '2',
    pai_soc_ob: 0,
    code: '12433',
    old_code: '{}',
    parties: 'MINING MINERAL RESOURCES Sarl',
    license: 'PR',
  },
  {
    gid: '3',
    pai_soc_ob: 0,
    code: '10196',
    old_code: '{}',
    parties: 'MINING MINERAL RESOURCES Sarl',
    license: 'PR',
  },
  {
    gid: '4',
    pai_soc_ob: 0,
    code: '8352',
    old_code: '{}',
    parties: 'MAADINI MINING',
    license: 'PE',
  },
];

function SelectableSample() {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(['2']));
  return (
    <div className="flex w-full max-w-xl flex-col gap-2" {...sid('data-table/selectable')}>
      <DataTable
        label="Compulsory social payments"
        columns={COLUMNS}
        rows={ROWS}
        getRowId={(r) => r.gid}
        selectable
        selectedIds={selected}
        onSelectionChange={setSelected}
        density="compact"
        className="max-h-56"
      />
      <p className="text-small text-muted-foreground">
        Filtered features: {selected.size === 0 ? 'all' : [...selected].join(', ')}
      </p>
    </div>
  );
}

export default defineEntry({
  id: 'data-table',
  name: 'Data table',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/data-table.tsx',
  purpose:
    'Sortable, scrollable attribute table with optional row checkboxes for filtering map features.',
  use: [
    'Inspecting feature attributes on map click (1 row or a stack of overlapping features).',
    'Displaying compact tabular data inside a dashboard widget or panel.',
  ],
  dontUse: ['Full multi-user source editing with locks: use SourceTableEditor.'],
  a11y: [
    'Semantic table with aria-label, sticky column headers, and aria-sort on sortable columns.',
    'Select-all checkbox exposes mixed (indeterminate) state; each row checkbox has a descriptive label.',
  ],
  tokens: [
    'background',
    'muted',
    'border',
    'foreground',
    'muted-foreground',
    'accent',
    'primary-soft',
  ],
  decision: {
    choice:
      'Generic sortable, scrollable DataTable built on @tanstack/react-table and MapX tokens.',
    why: 'Handles both single-feature clicks and multi-feature / multi-attribute stacks consistently across all 8 MapX themes.',
  },
  exports: ['DataTableColumn', 'DataTableProps', 'DataTable'],
  examples: [
    {
      id: 'selectable',
      title: 'Compact selectable (map click)',
      note: 'Check rows to filter features on the map; click column headers to sort.',
      render: () => <SelectableSample />,
    },
    {
      id: 'single',
      title: 'Single row & empty',
      render: () => (
        <div className="flex w-full max-w-xl flex-col gap-3" {...sid('data-table/single')}>
          <DataTable
            label="Single feature"
            columns={COLUMNS.slice(0, 3)}
            rows={ROWS.slice(0, 1)}
            getRowId={(r) => r.gid}
            density="compact"
          />
          <DataTable
            label="Empty table"
            columns={COLUMNS.slice(0, 3)}
            rows={[]}
            getRowId={(r) => r.gid}
            density="compact"
            emptyLabel="No attributes"
          />
        </div>
      ),
    },
  ],
});
