// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// The View type mirrors docs/schema.md "View shape". The samples below are
// `Required<…>` object literals: tsc rejects a missing field (Required) and
// an unknown one (excess property check), so their keys are exactly the
// type's keys, which the test compares with the documented tables.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { HAND_WRITTEN } from './fixture';
import { type View, type ViewData, VIEW_TYPES } from './types';

const schema = readFileSync(path.resolve(import.meta.dirname, '../../../docs/schema.md'), 'utf8');

/** Rows of the markdown tables in the "View shape" section, as cell arrays. */
function viewShapeTables(): string[][][] {
  const section = schema.split(/^## /m).find((s) => s.startsWith('View shape'));
  if (!section) throw new Error('docs/schema.md has no "View shape" section');
  const tables: string[][][] = [];
  let current: string[][] | null = null;
  for (const line of section.split('\n')) {
    if (!line.startsWith('|')) {
      current = null;
      continue;
    }
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.every((c) => /^-+$/.test(c))) continue;
    if (!current) {
      current = [];
      tables.push(current);
      continue; // header row
    }
    current.push(cells);
  }
  return tables;
}

const code = (cell: string | undefined): string => (cell ?? '').replace(/^`|`$/g, '');

const viewSample: Required<View> = {
  id: 'v',
  versionId: '9007199254740993',
  type: 'vt',
  projectId: null,
  editorId: null,
  modifiedAt: null,
  readers: ['public'],
  editorGroups: [],
  // The importer may store an empty document (view_data(null)).
  data: {},
};

const dataSample: Required<ViewData> = {
  title: {},
  abstract: {},
  classes: [],
  collections: [],
  projects: [],
  style: {},
  geometry: {},
  source: {},
  _legacy: {},
};

describe('View mirrors docs/schema.md "View shape"', () => {
  const [columns, dataKeys] = viewShapeTables();

  it('has one web field per documented column', () => {
    expect(columns?.length).toBeGreaterThan(0);
    expect(columns?.map((row) => code(row[2])).sort()).toEqual(Object.keys(viewSample).sort());
  });

  it('names each field after its column in camelCase', () => {
    const camel = (s: string) => s.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
    // Two documented renames: the stable id and the version id.
    const renamed: Record<string, string> = { view_id: 'id', id: 'versionId' };
    for (const row of columns ?? []) {
      const column = code(row[0]);
      expect(code(row[2]), column).toBe(renamed[column] ?? camel(column));
    }
  });

  it('documents the view types of the schema check', () => {
    const typeRow = columns?.find((row) => code(row[0]) === 'type');
    expect(typeRow?.[1]?.match(/`(\w+)`/g)?.map(code)).toEqual([...VIEW_TYPES]);
  });

  it('documents bigint columns as decimal strings (beyond Number.MAX_SAFE_INTEGER)', () => {
    const bigints = columns?.filter((row) => row[1]?.includes('bigint')) ?? [];
    expect(bigints.map((row) => code(row[0]))).toEqual(['id', 'editor_id']);
    for (const row of bigints) expect(row[1]).toMatch(/decimal string/);
    expect(typeof viewSample.versionId).toBe('string');
  });

  it('has one data field per documented data key', () => {
    expect(dataKeys?.map((row) => code(row[0])).sort()).toEqual(Object.keys(dataSample).sort());
  });

  it('documents the keys the importer does not check, which decode.ts must handle', () => {
    const unchecked = dataKeys
      ?.filter((row) => row[1]?.includes('unchecked'))
      .map((row) => code(row[0]));
    expect(unchecked).toEqual(['title', 'abstract', 'geometry', 'source']);
    expect(schema).toMatch(/Any key may be \*\*absent\*\*/);
  });
});

describe('hand-written fixture', () => {
  it('has the documented row shape and types', () => {
    for (const view of HAND_WRITTEN) {
      expect(VIEW_TYPES).toContain(view.type);
      expect(Object.keys(view).sort()).toEqual(Object.keys(viewSample).sort());
    }
  });
});
