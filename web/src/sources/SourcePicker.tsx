// SPDX-License-Identifier: GPL-3.0-or-later
// The one source picker (D-24): wherever a source is chosen (toolbox, view
// editor source and mask, raster and code metadata, joins), it is this field
// or this window, on the library search browser. A caller only says what it
// accepts (types, geometry, read or edit, excluded ids); it never restyles.
import { useMemo } from 'react';

import { sourceIcons } from '@/components/icons';
import { SearchPicker, SearchWindow } from '@/components/picker-field';
import type { SearchFilter, SearchResolver, SearchRow } from '@/components/search-browser';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { formatBytes } from '@/uploads/format';
import { resolveText } from '@/views/model';

import {
  searchSources,
  SOURCE_GEOMETRIES,
  SOURCE_TYPES,
  type SourceFacets,
  type SourceGeometry,
  type SourceItem,
  type SourceScope,
  type SourceSearch,
  type SourceType,
} from './search';

const TYPE_LABEL: Record<SourceType, MessageKey> = {
  vector: 'app_source_type_vector',
  tabular: 'app_source_type_tabular',
  join: 'app_source_type_join',
  external: 'app_source_type_external',
  pmtiles: 'app_source_type_pmtiles',
  cog: 'app_source_type_cog',
};
const GEOMETRY_LABEL: Record<SourceGeometry, MessageKey> = {
  point: 'app_geometry_point',
  line: 'app_geometry_line',
  polygon: 'app_geometry_polygon',
  unknown: 'app_source_geometry_unknown',
};
/** Types that hold rows: the geometry and size filters are theirs. */
const WITH_ROWS: readonly SourceType[] = ['vector', 'tabular', 'join'];

/** What a caller accepts; the project comes with it. */
export type SourceAccept = Omit<SourceScope, 'lang'>;

/**
 * The resolver of sources for the search browser: the search of a scope
 * (kept while the scope is the same), and how a source reads in the
 * interface language.
 */
export function useSourceResolver(
  scope: SourceAccept,
  search: SourceSearch = searchSources,
): SearchResolver<SourceItem, SourceFacets> {
  const { t, language } = useI18n();
  const key = JSON.stringify([
    scope.project,
    scope.accept ?? [],
    scope.geometry ?? [],
    scope.capability ?? 'read',
    scope.exclude ?? [],
    language,
  ]);
  const run = useMemo<SearchResolver<SourceItem, SourceFacets>['search']>(
    () => {
      const fixed: SourceScope = { ...scope, lang: language };
      return (request, signal) => search(fixed, request, signal);
    },
    // `key` stands for the scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, search],
  );
  const accept = scope.accept?.length ? scope.accept : SOURCE_TYPES;
  const geometry = scope.geometry?.length ? scope.geometry : SOURCE_GEOMETRIES;

  return useMemo(() => {
    const n = (v: number) => v.toLocaleString(language);
    const facts = (s: SourceItem): string[] => [
      ...(s.type ? [t(TYPE_LABEL[s.type])] : []),
      ...(s.geometry ?? []).map((g) => t(GEOMETRY_LABEL[g])),
      ...(typeof s.rows === 'number' ? [t('app_source_rows', { count: n(s.rows) })] : []),
      ...(typeof s.fields === 'number' && s.type !== 'external'
        ? [t('app_source_fields', { count: n(s.fields) })]
        : []),
      ...(typeof s.bytes === 'number' ? [formatBytes(s.bytes)] : []),
    ];
    const row = (s: SourceItem): SearchRow => ({
      id: s.id,
      title: resolveText(s.title, language).text || s.id,
      icon: s.type ? sourceIcons[s.type] : undefined,
      meta: facts(s),
    });
    const filters = (f: SourceFacets | undefined): SearchFilter[] => {
      const rows = accept.some((a) => WITH_ROWS.includes(a));
      return [
        ...(accept.length > 1
          ? [
              {
                kind: 'select' as const,
                id: 'type',
                label: t('app_source_filter_type'),
                options: accept.map((a) => ({
                  value: a,
                  label: t(TYPE_LABEL[a]),
                  count: f?.type[a] ?? 0,
                })),
              },
            ]
          : []),
        ...(rows && geometry.length > 1 && accept.includes('vector')
          ? [
              {
                kind: 'select' as const,
                id: 'geometry',
                label: t('app_source_filter_geometry'),
                options: geometry.map((g) => ({
                  value: g,
                  label: t(GEOMETRY_LABEL[g]),
                  count: f?.geometry[g] ?? 0,
                })),
              },
            ]
          : []),
        ...(f && f.editor.length > 1
          ? [
              {
                kind: 'select' as const,
                id: 'editor',
                label: t('app_source_filter_editor'),
                options: f.editor.map((e) => ({
                  value: String(e.id),
                  label: e.email ?? `#${e.id}`,
                  count: e.count,
                })),
              },
            ]
          : []),
        ...(f && Object.keys(f.tag).length > 0
          ? [
              {
                kind: 'select' as const,
                id: 'tag',
                label: t('app_source_filter_tag'),
                options: Object.entries(f.tag)
                  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], language))
                  .map(([value, count]) => ({ value, label: value, count })),
              },
            ]
          : []),
        {
          kind: 'range',
          id: 'modified',
          label: t('app_source_filter_modified'),
          type: 'date',
          from: 'from',
          to: 'to',
        },
        ...(rows
          ? [
              {
                kind: 'range' as const,
                id: 'rows',
                label: t('app_source_filter_rows'),
                type: 'number' as const,
                from: 'rows_min',
                to: 'rows_max',
              },
            ]
          : []),
      ];
    };
    const preview = (s: SourceItem) => {
      const day = s.modifiedAt ? new Date(s.modifiedAt) : null;
      const about = [
        s.editor?.email,
        day && !Number.isNaN(day.getTime())
          ? t('app_source_modified', {
              date: day.toLocaleDateString(language, { dateStyle: 'medium' }),
            })
          : null,
        typeof s.views === 'number' && s.views > 0
          ? t('app_source_views', { count: n(s.views) })
          : null,
      ].filter((x): x is string => Boolean(x));
      return (
        <div data-slot="source-preview" className="flex min-w-0 flex-col gap-0.5">
          <span dir="auto" className="truncate text-control text-foreground">
            {row(s).title}
          </span>
          <span className="truncate font-mono text-meta text-muted-foreground">{s.id}</span>
          <span className="truncate text-meta text-muted-foreground">{facts(s).join(' · ')}</span>
          {about.length > 0 && (
            <span className="truncate text-meta text-muted-foreground">{about.join(' · ')}</span>
          )}
          {s.tags && s.tags.length > 0 && (
            <span className="truncate text-meta text-muted-foreground">{s.tags.join(', ')}</span>
          )}
        </div>
      );
    };
    return {
      search: run,
      row,
      filters,
      preview,
      sorts: [
        { id: 'title', label: t('app_source_sort_title') },
        { id: 'recent', label: t('app_source_sort_recent') },
        { id: 'largest', label: t('app_source_sort_largest') },
      ],
    };
    // `key` stands for `accept` and `geometry`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, key, t, language]);
}

export interface SourcePickerProps extends SourceAccept {
  label: string;
  /** The chosen source: its id and titles are enough to show it. */
  value: SourceItem | null;
  onChange: (value: SourceItem | null) => void;
  hint?: string;
  error?: string;
  disabled?: boolean;
  /** The search (tests, another API); default: the project route. */
  search?: SourceSearch;
}

/** A form field that picks one source in the source browser. */
export function SourcePicker({
  label,
  value,
  onChange,
  hint,
  error,
  disabled,
  search,
  ...scope
}: SourcePickerProps) {
  const { t } = useI18n();
  const resolver = useSourceResolver(scope, search);
  return (
    <SearchPicker
      label={label}
      resolver={resolver}
      value={value ? [value] : []}
      onChange={(items) => onChange(items[0] ?? null)}
      windowTitle={t('app_source_select')}
      searchPlaceholder={t('app_source_search')}
      hint={hint}
      error={error}
      disabled={disabled}
    />
  );
}

export interface SourcePickerWindowProps extends SourceAccept {
  /** Title of the window (the tool that asks). */
  title: string;
  /** The button that applies the choice (default "Select"). */
  applyLabel?: string;
  onPick: (source: SourceItem, title: string) => void;
  onClose: () => void;
  focusRequest?: number;
  search?: SourceSearch;
}

/** The source browser alone, for a tool that starts by a source (mounted while open). */
export function SourcePickerWindow({
  title,
  applyLabel,
  onPick,
  onClose,
  focusRequest,
  search,
  ...scope
}: SourcePickerWindowProps) {
  const { t } = useI18n();
  const resolver = useSourceResolver(scope, search);
  return (
    <SearchWindow
      title={title}
      label={t('title_tools_sources')}
      searchPlaceholder={t('app_source_search')}
      resolver={resolver}
      value={[]}
      applyLabel={applyLabel}
      focusRequest={focusRequest}
      onCancel={onClose}
      onApply={(items) => {
        const source = items[0];
        if (source) onPick(source, resolver.row(source).title);
      }}
    />
  );
}
