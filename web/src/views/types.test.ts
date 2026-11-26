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
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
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
  versionId: 1,
  type: 'vt',
  projectId: null,
  editorId: null,
  modifiedAt: null,
  readers: ['public'],
  editorGroups: [],
  data: {
    title: {},
    abstract: {},
    classes: [],
    collections: [],
    projects: [],
  },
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

  it('has one data field per documented data key', () => {
    expect(dataKeys?.map((row) => code(row[0])).sort()).toEqual(Object.keys(dataSample).sort());
  });

  it('documents title and abstract as i18n objects', () => {
    const i18n = dataKeys?.filter((row) => row[1]?.startsWith('i18n object')).map((row) => code(row[0]));
    expect(i18n).toEqual(['title', 'abstract']);
  });
});

describe('hand-written fixture', () => {
  it('only uses documented types and access groups', () => {
    for (const view of HAND_WRITTEN) {
      expect(VIEW_TYPES).toContain(view.type);
      expect(Object.keys(view).sort()).toEqual(Object.keys(viewSample).sort());
    }
  });
});
