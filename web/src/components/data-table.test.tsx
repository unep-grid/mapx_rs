// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { DataTable, type DataTableColumn } from './data-table';

interface Row {
  id: string;
  code: string;
  amount: number;
  party: string;
}

const COLUMNS: readonly DataTableColumn<Row>[] = [
  { id: 'code', header: 'code', accessor: (r) => r.code },
  { id: 'amount', header: 'amount', accessor: (r) => r.amount, align: 'end' },
  { id: 'party', header: 'party', accessor: (r) => r.party },
];

const ROWS: readonly Row[] = [
  { id: '1', code: 'ZEA-298', amount: 20, party: 'Beta Mining' },
  { id: '2', code: '12433', amount: 5, party: 'Alpha Resources' },
  { id: '3', code: '8352', amount: 100, party: 'Gamma Corp' },
];

describe('DataTable', () => {
  it('renders headers and rows', () => {
    render(<DataTable label="Payments" columns={COLUMNS} rows={ROWS} getRowId={(r) => r.id} />);
    expect(screen.getByRole('table', { name: 'Payments' })).toBeInTheDocument();
    expect(screen.getByText('ZEA-298')).toBeInTheDocument();
    expect(screen.getByText('Alpha Resources')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
  });

  it('shows emptyLabel when rows are empty', () => {
    render(
      <DataTable
        label="Empty"
        columns={COLUMNS}
        rows={[]}
        getRowId={(r) => r.id}
        emptyLabel="No rows"
      />,
    );
    expect(screen.getByText('No rows')).toBeInTheDocument();
  });

  it('sorts ascending and descending when clicking a column header', () => {
    render(<DataTable label="Sortable" columns={COLUMNS} rows={ROWS} getRowId={(r) => r.id} />);

    const partyHeader = screen.getByRole('button', { name: 'party' });
    fireEvent.click(partyHeader);

    const getOrder = () =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map((r) => within(r).getAllByRole('cell')[2]?.textContent);

    expect(getOrder()).toEqual(['Alpha Resources', 'Beta Mining', 'Gamma Corp']);
    expect(partyHeader.closest('th')).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.click(partyHeader);
    expect(getOrder()).toEqual(['Gamma Corp', 'Beta Mining', 'Alpha Resources']);
    expect(partyHeader.closest('th')).toHaveAttribute('aria-sort', 'descending');
  });

  it('supports row selection and select-all with indeterminate state', () => {
    const onChange = vi.fn();

    function Controlled() {
      const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
      return (
        <DataTable
          label="Selectable"
          columns={COLUMNS}
          rows={ROWS}
          getRowId={(r) => r.id}
          selectable
          selectedIds={selected}
          onSelectionChange={(next) => {
            setSelected(next);
            onChange(next);
          }}
        />
      );
    }

    render(<Controlled />);
    const selectAll = screen.getByRole('checkbox', { name: 'Select all' });
    expect(selectAll).toHaveAttribute('data-state', 'unchecked');

    const row1 = screen.getByRole('checkbox', { name: 'Select row 1' });
    fireEvent.click(row1);
    expect(selectAll).toHaveAttribute('data-state', 'indeterminate');
    expect(onChange).toHaveBeenLastCalledWith(new Set(['1']));

    // Clicking select-all when indeterminate selects all rows.
    fireEvent.click(selectAll);
    expect(selectAll).toHaveAttribute('data-state', 'checked');
    expect(onChange).toHaveBeenLastCalledWith(new Set(['1', '2', '3']));

    // Clicking select-all when all checked clears selection.
    fireEvent.click(selectAll);
    expect(selectAll).toHaveAttribute('data-state', 'unchecked');
    expect(onChange).toHaveBeenLastCalledWith(new Set());
  });
});
