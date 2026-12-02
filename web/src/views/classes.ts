// SPDX-License-Identifier: GPL-3.0-or-later
// Classes of an attribute for the auto style (`GET
// /projects/{p}/views/{v}/classes`, view_classes.rs), decoded as untrusted.
import type { ClassEntry } from '@/map/style-draft';

export type ClassMethod = 'jenks' | 'quantile' | 'equal_interval' | 'heads_tails';
export const CLASS_METHODS: readonly ClassMethod[] = [
  'jenks',
  'quantile',
  'equal_interval',
  'heads_tails',
];

export type Classes =
  | {
      kind: 'number';
      attribute: string;
      /** Features with a value (the null value left out). */
      count: number;
      min: number;
      max: number;
      classes: Extract<ClassEntry, { kind: 'range' }>[];
    }
  | {
      kind: 'text';
      attribute: string;
      classes: Extract<ClassEntry, { kind: 'value' }>[];
      /** More values than listed. */
      truncated: boolean;
    };

export interface ClassesQuery {
  attribute: string;
  method: ClassMethod;
  bins: number;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function decodeClasses(body: unknown): Classes | null {
  if (!isObject(body) || typeof body.attribute !== 'string') return null;
  if (body.kind === 'number' && Array.isArray(body.classes)) {
    const classes = body.classes.flatMap((c) =>
      isObject(c) && finite(c.from) && finite(c.to) && finite(c.count)
        ? [{ kind: 'range' as const, from: c.from, to: c.to, count: c.count }]
        : [],
    );
    return {
      kind: 'number',
      attribute: body.attribute,
      count: finite(body.count) ? body.count : 0,
      min: finite(body.min) ? body.min : 0,
      max: finite(body.max) ? body.max : 0,
      classes,
    };
  }
  if (body.kind === 'text' && Array.isArray(body.values)) {
    const classes = body.values.flatMap((v) =>
      isObject(v) && typeof v.value === 'string' && finite(v.count)
        ? [{ kind: 'value' as const, value: v.value, count: v.count }]
        : [],
    );
    return { kind: 'text', attribute: body.attribute, classes, truncated: body.truncated === true };
  }
  return null;
}

export type LoadClasses = (
  project: string,
  view: string,
  query: ClassesQuery,
  signal?: AbortSignal,
) => Promise<Classes | null>;

export const loadClasses: LoadClasses = async (project, view, query, signal) => {
  const q = new URLSearchParams({
    attribute: query.attribute,
    method: query.method,
    bins: String(query.bins),
  });
  try {
    const res = await fetch(
      `/api/projects/${encodeURIComponent(project)}/views/${encodeURIComponent(view)}/classes?${q}`,
      { signal, credentials: 'same-origin' },
    );
    if (!res.ok) return null;
    return decodeClasses(await res.json());
  } catch {
    return null;
  }
};
