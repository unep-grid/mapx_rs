// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Generic sortable, horizontally & vertically scrollable data table with
 * optional row checkboxes (for map click inspection, compact tables, etc.).
 * Built on @tanstack/react-table and MapX tokens only.
 */
import {
  flexRender,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { Checkbox } from './ui/checkbox';

export interface DataTableColumn<T> {
  /** Unique column identifier. */
  id: string;
  /** Display header text. */
  header: string;
  /** Value accessor used for sorting and default rendering. */
  accessor?: (row: T) => unknown;
  /** Optional custom cell renderer. */
  cell?: (row: T) => ReactNode;
  /** Whether clicking the header sorts by this column (default true). */
  sortable?: boolean;
  /** Horizontal alignment of header and cells. */
  align?: 'start' | 'end';
}

export interface DataTableProps<T> {
  /** Accessible name for the table. */
  label?: string;
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  getRowId: (row: T, index: number) => string;
  /** Show a leading checkbox column for row filtering / selection. */
  selectable?: boolean;
  selectedIds?: ReadonlySet<string>;
  onSelectionChange?: (next: Set<string>) => void;
  selectAllLabel?: string;
  selectRowLabel?: (row: T, index: number) => string;
  /** Compact density for dashboard widgets; default for windows. */
  density?: 'compact' | 'default';
  /** Message shown when `rows` is empty. */
  emptyLabel?: string;
  className?: string;
}

const FEATURES = tableFeatures({});

interface SortState {
  id: string;
  desc: boolean;
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined || a === '') return 1;
  if (b === null || b === undefined || b === '') return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return formatCell(a).localeCompare(formatCell(b), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

export function DataTable<T extends RowData>({
  label,
  columns,
  rows,
  getRowId,
  selectable = false,
  selectedIds,
  onSelectionChange,
  selectAllLabel = 'Select all',
  selectRowLabel = (_row, i) => `Select row ${i + 1}`,
  density = 'default',
  emptyLabel = '',
  className,
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortState[]>([]);

  const sortedData = useMemo(() => {
    const active = sorting[0];
    if (!active) return rows as T[];
    const col = columns.find((c) => c.id === active.id);
    if (!col) return rows as T[];
    const get = (row: T) =>
      col.accessor ? col.accessor(row) : (row as Record<string, unknown>)[col.id];
    const factor = active.desc ? -1 : 1;
    return [...rows].sort((a, b) => compareValues(get(a), get(b)) * factor);
  }, [rows, columns, sorting]);

  const colDefs = useMemo<ColumnDef<typeof FEATURES, T, unknown>[]>(
    () =>
      columns.map((c) => ({
        id: c.id,
        header: c.header,
        accessorFn: (row) =>
          c.accessor ? c.accessor(row) : (row as Record<string, unknown>)[c.id],
        meta: { align: c.align ?? 'start', renderCell: c.cell, sortable: c.sortable !== false },
      })),
    [columns],
  );

  const table = useTable<typeof FEATURES, T>({
    features: FEATURES,
    data: sortedData,
    columns: colDefs,
    getRowId,
  });

  const sortedRows = table.getRowModel().rows;
  const allIds = useMemo(() => sortedRows.map((r) => r.id), [sortedRows]);
  const selectedCount = useMemo(
    () => (selectedIds ? allIds.filter((id) => selectedIds.has(id)).length : 0),
    [allIds, selectedIds],
  );
  const allSelected = allIds.length > 0 && selectedCount === allIds.length;
  const someSelected = selectedCount > 0 && selectedCount < allIds.length;

  const toggleAll = () => {
    if (!onSelectionChange) return;
    if (allSelected) {
      const next = new Set(selectedIds);
      for (const id of allIds) next.delete(id);
      onSelectionChange(next);
    } else {
      const next = new Set(selectedIds);
      for (const id of allIds) next.add(id);
      onSelectionChange(next);
    }
  };

  const toggleRow = (id: string) => {
    if (!onSelectionChange) return;
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectionChange(next);
  };

  const toggleSort = (colId: string) => {
    setSorting((prev) => {
      const current = prev.find((s) => s.id === colId);
      if (!current) return [{ id: colId, desc: false }];
      if (!current.desc) return [{ id: colId, desc: true }];
      return [];
    });
  };

  const cellPad = density === 'compact' ? 'px-2.5 py-1.5 text-small' : 'px-3 py-2 text-control';

  return (
    <div
      data-slot="data-table"
      data-density={density}
      className={cn(
        'relative w-full overflow-auto rounded-md border border-border bg-background',
        className,
      )}>
      <table aria-label={label} className="w-max min-w-full border-collapse text-start">
        <thead className="sticky top-0 z-10 bg-muted">
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id} className="border-b border-border">
              {selectable && (
                <th
                  scope="col"
                  className={cn(
                    'w-9 border-e border-border text-center align-middle',
                    density === 'compact' ? 'px-2 py-1.5' : 'px-2.5 py-2',
                  )}>
                  <div className="flex items-center justify-center">
                    <Checkbox
                      aria-label={selectAllLabel}
                      checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                      disabled={allIds.length === 0}
                      onCheckedChange={toggleAll}
                    />
                  </div>
                </th>
              )}
              {group.headers.map((header) => {
                const col = header.column;
                const sortEntry = sorting.find((s) => s.id === col.id);
                const sorted = sortEntry ? (sortEntry.desc ? 'desc' : 'asc') : false;
                const meta = col.columnDef.meta as
                  | {
                      align?: 'start' | 'end';
                      renderCell?: (row: T) => ReactNode;
                      sortable?: boolean;
                    }
                  | undefined;
                const canSort = meta?.sortable !== false;
                const ariaSort =
                  sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none';
                return (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={canSort ? ariaSort : undefined}
                    className={cn(
                      'border-e border-border last:border-e-0 font-normal whitespace-nowrap text-foreground',
                      cellPad,
                      meta?.align === 'end' && 'text-end',
                    )}>
                    {canSort ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.id)}
                        className={cn(
                          'inline-flex w-full items-center gap-1.5 rounded-xs text-foreground hover:text-primary',
                          meta?.align === 'end' && 'justify-end',
                          focusRing,
                        )}>
                        <span className="truncate">
                          {flexRender(col.columnDef.header, header.getContext())}
                        </span>
                        {sorted === 'asc' ? (
                          <ArrowUp aria-hidden="true" className="size-3 shrink-0 text-primary" />
                        ) : sorted === 'desc' ? (
                          <ArrowDown aria-hidden="true" className="size-3 shrink-0 text-primary" />
                        ) : (
                          <ArrowUpDown
                            aria-hidden="true"
                            className="size-3 shrink-0 text-muted-foreground opacity-60"
                          />
                        )}
                      </button>
                    ) : (
                      flexRender(col.columnDef.header, header.getContext())
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {sortedRows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length + (selectable ? 1 : 0)}
                className={cn('text-center text-muted-foreground', cellPad)}>
                {emptyLabel}
              </td>
            </tr>
          ) : (
            sortedRows.map((row, idx) => {
              const checked = selectedIds?.has(row.id) ?? false;
              return (
                <tr
                  key={row.id}
                  data-selected={checked ? 'true' : undefined}
                  className={cn(
                    'border-b border-border last:border-b-0 transition-colors hover:bg-accent',
                    checked && 'bg-primary-soft',
                  )}>
                  {selectable && (
                    <td
                      className={cn(
                        'w-9 border-e border-border text-center align-middle',
                        density === 'compact' ? 'px-2 py-1.5' : 'px-2.5 py-2',
                      )}>
                      <div className="flex items-center justify-center">
                        <Checkbox
                          aria-label={selectRowLabel(row.original, idx)}
                          checked={checked}
                          onCheckedChange={() => toggleRow(row.id)}
                        />
                      </div>
                    </td>
                  )}
                  {row.getAllCells().map((cell) => {
                    const meta = cell.column.columnDef.meta as
                      { align?: 'start' | 'end'; renderCell?: (row: T) => ReactNode } | undefined;
                    const content = meta?.renderCell
                      ? meta.renderCell(row.original)
                      : formatCell(cell.getValue());
                    return (
                      <td
                        key={cell.id}
                        className={cn(
                          'max-w-72 truncate border-e border-border last:border-e-0 text-foreground',
                          cellPad,
                          meta?.align === 'end' && 'text-end tabular-nums',
                        )}
                        title={typeof content === 'string' ? content : undefined}>
                        {content}
                      </td>
                    );
                  })}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
