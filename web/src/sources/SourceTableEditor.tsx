// SPDX-License-Identifier: GPL-3.0-or-later
// Multi-user source attribute & geometry table editor in a FloatingWindow.
// Built exclusively from /gallery components, @tanstack/react-table, and
// @tanstack/react-virtual with keyset pagination, live WebSocket patches,
// atomic PostgreSQL locks (table & geometry), and pluggable GeometryMockDialog.
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  columnSizingFeature,
  createColumnHelper,
  flexRender,
  tableFeatures,
  useTable,
  type ColumnDef,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, Crosshair, Lock, Pencil, Users } from 'lucide-react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { FloatingWindow } from '@/components/floating-window';
import { IconButton } from '@/components/icon-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import { cn } from '@/lib/utils';
import { MapContext } from '@/map/context';
import { notify } from '@/notifications';
import { useOptionalProjects } from '@/projects/store';
import { resolveText } from '@/views/model';

import { GeometryMockDialog } from './GeometryMockDialog';
import { sourceEditorStore, type OpenSourceEditor } from './store';
import type {
  CellPatch,
  GeomStatus,
  RoomMember,
  SourceColumn,
  SourceFeatureResponse,
  SourceIdentity,
  SourceLocks,
  SourceRow,
  SourceTablePageResponse,
  WsConnectionStatus,
} from './types';
import { SourceEditSession } from './ws-client';

const PAGE_SIZE = 100;
const ROW_HEIGHT = 36;
const EMPTY_LOCKS: SourceLocks = { table: null, geometry: null };
const TABLE_FEATURES = tableFeatures({ columnSizingFeature });
const columnHelper = createColumnHelper<typeof TABLE_FEATURES, SourceRow>();

function pendingKey(gid: number, column: string): string {
  return `${gid}:${column}`;
}

function parseInputValue(
  raw: string,
  col: SourceColumn,
): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    if (col.nullable) return { ok: true, value: null };
    if (col.simpleType === 'string') return { ok: true, value: '' };
    return { ok: false, error: `${col.name} cannot be empty` };
  }
  switch (col.simpleType) {
    case 'integer': {
      if (!/^-?\d+$/.test(trimmed)) return { ok: false, error: 'Expected integer' };
      return { ok: true, value: Number.parseInt(trimmed, 10) };
    }
    case 'number': {
      const n = Number(trimmed);
      if (!Number.isFinite(n)) return { ok: false, error: 'Expected number' };
      return { ok: true, value: n };
    }
    case 'boolean': {
      const lower = trimmed.toLowerCase();
      if (lower === 'true' || lower === '1' || lower === 't') return { ok: true, value: true };
      if (lower === 'false' || lower === '0' || lower === 'f') return { ok: true, value: false };
      return { ok: false, error: 'Expected true or false' };
    }
    case 'json': {
      try {
        return { ok: true, value: JSON.parse(trimmed) };
      } catch {
        return { ok: false, error: 'Invalid JSON' };
      }
    }
    default:
      return { ok: true, value: raw };
  }
}

function headerTypeAccent(colId: string, columns: SourceColumn[]): string {
  if (colId === '__mx_geom_action') return 'border-t-sky-500';
  if (colId === 'gid') return 'border-t-muted-foreground/40';
  const col = columns.find((c) => c.name === colId);
  if (!col) return 'border-t-transparent';
  switch (col.simpleType) {
    case 'integer':
    case 'number':
      return 'border-t-amber-500';
    case 'string':
      return 'border-t-emerald-500';
    case 'boolean':
      return 'border-t-violet-500';
    case 'date':
    case 'timestamp':
      return 'border-t-cyan-500';
    case 'json':
      return 'border-t-pink-500';
    default:
      return 'border-t-transparent';
  }
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** Host mounted in Shell: renders one FloatingWindow per open source editor. */
export function SourceTableEditorWindows() {
  const { current } = useOptionalProjects();
  const open = useSyncExternalStore(sourceEditorStore.subscribe, sourceEditorStore.getSnapshot);

  useEffect(() => {
    sourceEditorStore.closeAllForOtherProject(current?.id ?? null);
  }, [current?.id]);

  return open.map((win) => (
    <SourceTableEditorWindow
      key={win.key}
      win={win}
      onClose={() => sourceEditorStore.close(win.key)}
    />
  ));
}

function SourceTableEditorWindow({ win, onClose }: { win: OpenSourceEditor; onClose: () => void }) {
  const { language } = useI18n();
  const map = useContext(MapContext);

  const [title, setTitle] = useState(win.title ?? win.sourceId);
  const [columns, setColumns] = useState<SourceColumn[]>([]);
  const [rows, setRows] = useState<SourceRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [hasGeom, setHasGeom] = useState(false);
  const [geomSimpleType, setGeomSimpleType] = useState<'point' | 'line' | 'polygon' | null>(null);
  const [identity, setIdentity] = useState<SourceIdentity | null>(null);
  const [geometryEditAllowed, setGeometryEditAllowed] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortColumn, setSortColumn] = useState<string>('gid');
  const [sortDesc, setSortDesc] = useState(false);

  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('connecting');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [locks, setLocks] = useState<SourceLocks>(EMPTY_LOCKS);

  const [batchMode, setBatchMode] = useState(false);
  const [pendingEdits, setPendingEdits] = useState<Map<string, CellPatch>>(() => new Map());
  const [savingBatch, setSavingBatch] = useState(false);
  const [editingCell, setEditingCell] = useState<{
    gid: number;
    column: string;
    draft: string;
  } | null>(null);
  const [cellError, setCellError] = useState<string | null>(null);

  const [geomEditGid, setGeomEditGid] = useState<number | null>(null);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);

  const sessionRef = useRef<SourceEditSession | null>(null);
  const nextAfterGidRef = useRef<number | null>(null);
  const loadedCountRef = useRef(0);
  const fetchingRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Debounce search text.
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchQuery(searchInput.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const refreshMapTiles = useCallback(() => {
    if (!map) return;
    // Trigger MapLibre vector tile reload on any source matching this sourceId.
    const style = map.getStyle();
    if (!style?.sources) return;
    for (const id of Object.keys(style.sources)) {
      if (id.includes(win.sourceId)) {
        const src = map.getSource(id);
        if (
          src &&
          'reload' in src &&
          typeof (src as { reload?: () => void }).reload === 'function'
        ) {
          (src as { reload: () => void }).reload();
        }
      }
    }
  }, [map, win.sourceId]);

  const fetchPage = useCallback(
    async (reset: boolean) => {
      if (fetchingRef.current) return;
      fetchingRef.current = true;
      if (reset) {
        setLoading(true);
        setLoadError(null);
      } else {
        setLoadingMore(true);
      }
      try {
        const params = new URLSearchParams();
        params.set('limit', String(PAGE_SIZE));
        if (searchQuery) params.set('q', searchQuery);
        if (sortColumn) params.set('sort', sortColumn);
        if (sortDesc) params.set('desc', '1');
        if (!reset) {
          params.set('count', '0');
          if (sortColumn === 'gid' && nextAfterGidRef.current !== null) {
            params.set('after_gid', String(nextAfterGidRef.current));
          } else {
            params.set('offset', String(loadedCountRef.current));
          }
        }
        const res = await fetch(
          `/api/projects/${encodeURIComponent(win.projectId)}/sources/${encodeURIComponent(win.sourceId)}/table?${params.toString()}`,
          { credentials: 'same-origin' },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const page = (await res.json()) as SourceTablePageResponse;
        const resolvedTitle = resolveText(page.title, language).text || page.sourceId;
        setTitle(resolvedTitle);
        setColumns(page.columns);
        setHasGeom(page.hasGeom);
        setGeomSimpleType(page.geomSimpleType);
        setIdentity(page.identity);
        setGeometryEditAllowed(page.geometryEditAllowed);
        setLocks(page.locks);
        if (page.total !== null) setTotal(page.total);
        nextAfterGidRef.current = page.nextAfterGid;

        if (reset) {
          setRows(page.rows);
          loadedCountRef.current = page.rows.length;
        } else {
          setRows((prev) => {
            const seen = new Set(prev.map((r) => r.gid));
            const merged = [...prev];
            for (const r of page.rows) {
              if (!seen.has(r.gid)) merged.push(r);
            }
            loadedCountRef.current = merged.length;
            return merged;
          });
        }
        setHasMore(page.rows.length === PAGE_SIZE);
      } catch (e: unknown) {
        setLoadError(e instanceof Error ? e.message : 'Failed to load table');
      } finally {
        fetchingRef.current = false;
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [win.projectId, win.sourceId, searchQuery, sortColumn, sortDesc, language],
  );

  // Initial load and reload on search/sort change.
  useEffect(() => {
    nextAfterGidRef.current = null;
    loadedCountRef.current = 0;
    void fetchPage(true);
  }, [fetchPage]);

  // Real-time WebSocket session.
  const fetchPageRef = useRef(fetchPage);
  fetchPageRef.current = fetchPage;

  useEffect(() => {
    const sess = new SourceEditSession(win.projectId, win.sourceId, {
      onStatus: setWsStatus,
      onJoined: (payload, resyncNeeded) => {
        setSessionId(payload.sessionId);
        setMembers(payload.members);
        setLocks(payload.locks);
        setGeometryEditAllowed(payload.geometryEditAllowed);
        if (resyncNeeded) {
          void fetchPageRef.current(true);
        }
      },
      onMembersChanged: setMembers,
      onLocksChanged: setLocks,
      onPatchesApplied: (payload) => {
        setRows((prev) => {
          let changed = false;
          const next = prev.map((row) => {
            let updated: SourceRow | null = null;
            for (const c of payload.cells) {
              if (c.gid === row.gid) {
                updated ??= { ...row };
                updated[c.column] = c.value;
              }
            }
            if (payload.geom && payload.geom.gid === row.gid) {
              updated ??= { ...row };
              updated.__mx_geom_status = payload.geom.geomStatus;
            }
            if (updated) {
              changed = true;
              return updated;
            }
            return row;
          });
          return changed ? next : prev;
        });
        refreshMapTiles();
      },
      onResyncRequired: () => {
        void fetchPageRef.current(true);
      },
    });
    sessionRef.current = sess;
    return () => {
      sess.close();
      sessionRef.current = null;
    };
  }, [win.projectId, win.sourceId, refreshMapTiles]);

  // Derived lock state.
  const externalLock = useMemo(() => {
    const t = locks.table;
    if (t && t.sessionId !== sessionId) return { scope: 'table' as const, holder: t };
    const g = locks.geometry;
    if (g && g.sessionId !== sessionId) return { scope: 'geometry' as const, holder: g };
    return null;
  }, [locks, sessionId]);

  const canWrite =
    wsStatus === 'connected' && externalLock === null && identity !== null && identity.gidValid;

  const handleToggleBatchMode = useCallback(async () => {
    const sess = sessionRef.current;
    if (!sess) return;
    if (!batchMode) {
      try {
        const nextLocks = await sess.acquireLock('table');
        setLocks(nextLocks);
        setBatchMode(true);
      } catch (e: unknown) {
        notify({
          title: e instanceof Error ? e.message : 'Could not acquire table lock',
          project: win.projectId,
        });
      }
      return;
    }
    if (pendingEdits.size > 0) {
      setDiscardConfirmOpen(true);
      return;
    }
    try {
      const nextLocks = await sess.releaseLock('table');
      setLocks(nextLocks);
      setBatchMode(false);
    } catch (e: unknown) {
      notify({
        title: e instanceof Error ? e.message : 'Could not release table lock',
        project: win.projectId,
      });
    }
  }, [batchMode, pendingEdits.size, win.projectId]);

  const handleDiscardBatch = useCallback(async () => {
    setDiscardConfirmOpen(false);
    setPendingEdits(new Map());
    setEditingCell(null);
    const sess = sessionRef.current;
    if (sess && batchMode) {
      try {
        const nextLocks = await sess.releaseLock('table');
        setLocks(nextLocks);
      } catch {
        // Lock released on disconnect if needed.
      }
    }
    setBatchMode(false);
  }, [batchMode]);

  const handleSaveBatch = useCallback(async () => {
    const sess = sessionRef.current;
    if (!sess || pendingEdits.size === 0) return;
    setSavingBatch(true);
    try {
      await sess.updateCells(Array.from(pendingEdits.values()));
      setPendingEdits(new Map());
      const nextLocks = await sess.releaseLock('table');
      setLocks(nextLocks);
      setBatchMode(false);
      notify({ title: `Saved ${pendingEdits.size} cell update(s)`, project: win.projectId });
    } catch (e: unknown) {
      notify({
        title: e instanceof Error ? e.message : 'Failed to save changes',
        project: win.projectId,
      });
    } finally {
      setSavingBatch(false);
    }
  }, [pendingEdits, win.projectId]);

  const commitCellEdit = useCallback(
    async (gid: number, col: SourceColumn, rawDraft: string) => {
      const parsed = parseInputValue(rawDraft, col);
      if (!parsed.ok) {
        setCellError(parsed.error);
        return;
      }
      setCellError(null);
      setEditingCell(null);

      if (batchMode) {
        setPendingEdits((prev) => {
          const next = new Map(prev);
          next.set(pendingKey(gid, col.name), { gid, column: col.name, value: parsed.value });
          return next;
        });
        return;
      }

      const sess = sessionRef.current;
      if (!sess) return;
      try {
        await sess.updateCells([{ gid, column: col.name, value: parsed.value }]);
      } catch (e: unknown) {
        notify({
          title: e instanceof Error ? e.message : 'Failed to update cell',
          project: win.projectId,
        });
      }
    },
    [batchMode, win.projectId],
  );

  const handleZoomFeature = useCallback(
    async (gid: number) => {
      if (!map) return;
      try {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(win.projectId)}/sources/${encodeURIComponent(win.sourceId)}/features/${gid}`,
          { credentials: 'same-origin' },
        );
        if (!res.ok) return;
        const feat = (await res.json()) as SourceFeatureResponse;
        if (!feat.bbox) {
          notify({ title: 'Feature has no geometry to zoom to', project: win.projectId });
          return;
        }
        const [minx, miny, maxx, maxy] = feat.bbox;
        map.fitBounds(
          [
            [minx, miny],
            [maxx, maxy],
          ],
          { padding: 60, maxZoom: 15 },
        );
      } catch {
        // Ignore transient zoom fetch errors.
      }
    },
    [map, win.projectId, win.sourceId],
  );

  const handleOpenGeomEdit = useCallback(
    async (gid: number) => {
      const sess = sessionRef.current;
      if (!sess) return;
      try {
        const nextLocks = await sess.acquireLock('geometry');
        setLocks(nextLocks);
        setGeomEditGid(gid);
      } catch (e: unknown) {
        notify({
          title: e instanceof Error ? e.message : 'Could not acquire geometry lock',
          project: win.projectId,
        });
      }
    },
    [win.projectId],
  );

  const handleCancelGeomEdit = useCallback(() => {
    setGeomEditGid(null);
    const sess = sessionRef.current;
    if (sess) {
      void sess
        .releaseLock('geometry')
        .then(setLocks)
        .catch(() => {});
    }
  }, []);

  const handleSaveGeomEdit = useCallback(
    async (geojson: Record<string, unknown> | null) => {
      const sess = sessionRef.current;
      if (!sess || geomEditGid === null) return;
      await sess.updateGeom(geomEditGid, geojson);
      const nextLocks = await sess.releaseLock('geometry');
      setLocks(nextLocks);
      setGeomEditGid(null);
      notify({ title: `Updated geometry for feature #${geomEditGid}`, project: win.projectId });
    },
    [geomEditGid, win.projectId],
  );

  const handleRequestClose = useCallback(() => {
    if (pendingEdits.size > 0) {
      setCloseConfirmOpen(true);
      return;
    }
    onClose();
  }, [pendingEdits.size, onClose]);

  // Build TanStack Table v9 columns.
  const tableColumns = useMemo<ColumnDef<typeof TABLE_FEATURES, SourceRow, unknown>[]>(() => {
    const defs: ColumnDef<typeof TABLE_FEATURES, SourceRow, unknown>[] = [];

    if (hasGeom) {
      defs.push(
        columnHelper.display({
          id: '__mx_geom_action',
          header: () => (
            <span className="text-meta font-semibold" title="PostGIS geometry">
              Geom
            </span>
          ),
          size: 112,
          cell: ({ row }) => {
            const gid = row.original.gid;
            const status: GeomStatus = row.original.__mx_geom_status ?? 'null';
            return (
              <div
                className="flex items-center justify-center gap-1 px-1"
                data-testid={`geom-cell-${gid}`}
                data-geom-status={status}>
                {geometryEditAllowed && (
                  <IconButton
                    shape="square"
                    aria-label={`Edit geometry ${gid}`}
                    title={status === 'present' ? 'Edit geometry' : `Add geometry (${status})`}
                    disabled={!canWrite || batchMode}
                    onClick={() => void handleOpenGeomEdit(gid)}>
                    <Pencil aria-hidden="true" />
                  </IconButton>
                )}
                {status === 'present' ? (
                  <IconButton
                    shape="square"
                    aria-label={`Zoom to feature ${gid}`}
                    title="Zoom to feature"
                    onClick={() => void handleZoomFeature(gid)}>
                    <Crosshair aria-hidden="true" />
                  </IconButton>
                ) : (
                  <span className="text-meta italic text-muted-foreground">{status}</span>
                )}
              </div>
            );
          },
        }),
      );
    }

    for (const col of columns) {
      defs.push(
        columnHelper.accessor((r) => r[col.name], {
          id: col.name,
          size: col.name === 'gid' ? 76 : 160,
          header: () => {
            const active = sortColumn === col.name;
            return (
              <button
                type="button"
                title={`${col.name} (${col.pgType})`}
                className="flex w-full items-center gap-1 text-left font-medium text-foreground hover:text-primary"
                onClick={() => {
                  if (sortColumn === col.name) {
                    setSortDesc((d) => !d);
                  } else {
                    setSortColumn(col.name);
                    setSortDesc(false);
                  }
                }}>
                <span className="truncate">{col.name}</span>
                {active &&
                  (sortDesc ? (
                    <ArrowDown className="size-3 shrink-0" />
                  ) : (
                    <ArrowUp className="size-3 shrink-0" />
                  ))}
              </button>
            );
          },
          cell: ({ row }) => {
            const gid = row.original.gid;
            const pKey = pendingKey(gid, col.name);
            const pending = pendingEdits.get(pKey);
            const val = pending ? pending.value : row.original[col.name];
            const isEditing =
              editingCell !== null && editingCell.gid === gid && editingCell.column === col.name;

            if (isEditing) {
              const hasErr = cellError !== null;
              return (
                <div className="relative h-full w-full p-0.5">
                  <input
                    autoFocus
                    aria-label={`Edit ${col.name} row ${gid}`}
                    aria-invalid={hasErr}
                    className={cn(
                      'h-7 w-full rounded-sm border bg-background px-1.5 text-small text-foreground outline-none',
                      hasErr
                        ? 'border-destructive ring-1 ring-destructive'
                        : 'border-primary ring-1 ring-primary/40',
                    )}
                    value={editingCell.draft}
                    onChange={(e) => {
                      if (cellError) setCellError(null);
                      setEditingCell((prev) => (prev ? { ...prev, draft: e.target.value } : null));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void commitCellEdit(gid, col, editingCell.draft);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setCellError(null);
                        setEditingCell(null);
                      }
                    }}
                    onBlur={() => void commitCellEdit(gid, col, editingCell.draft)}
                  />
                  {hasErr && (
                    <div
                      role="alert"
                      className="pointer-events-none absolute start-0 top-full z-30 mt-1 whitespace-nowrap rounded-sm border border-destructive bg-background px-2 py-1 text-meta font-medium text-destructive shadow-md">
                      {cellError}
                    </div>
                  )}
                </div>
              );
            }

            const editable = col.editable && canWrite;
            return (
              <div
                data-testid={`cell-${gid}-${col.name}`}
                tabIndex={editable ? 0 : undefined}
                role={editable ? 'button' : undefined}
                className={cn(
                  'flex h-full w-full items-center truncate px-1.5 text-small',
                  pending && 'bg-primary/15 font-medium',
                  editable &&
                    'cursor-text hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring',
                  !col.editable && 'text-muted-foreground',
                )}
                onDoubleClick={() => {
                  if (!editable) return;
                  setCellError(null);
                  setEditingCell({ gid, column: col.name, draft: formatCellValue(val) });
                }}
                onKeyDown={(e) => {
                  if (editable && (e.key === 'Enter' || e.key === 'F2')) {
                    e.preventDefault();
                    setCellError(null);
                    setEditingCell({ gid, column: col.name, draft: formatCellValue(val) });
                  }
                }}>
                {val === null || val === undefined ? (
                  <span className="italic text-muted-foreground/60">null</span>
                ) : (
                  formatCellValue(val)
                )}
              </div>
            );
          },
        }),
      );
    }

    return defs;
  }, [
    hasGeom,
    columns,
    sortColumn,
    sortDesc,
    pendingEdits,
    editingCell,
    canWrite,
    batchMode,
    geometryEditAllowed,
    cellError,
    commitCellEdit,
    handleZoomFeature,
    handleOpenGeomEdit,
  ]);

  const table = useTable<typeof TABLE_FEATURES, SourceRow>({
    features: TABLE_FEATURES,
    data: rows,
    columns: tableColumns,
    getRowId: (row) => String(row.gid),
  });

  const tableRows = table.getRowModel().rows;
  const virtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  const virtualItems = virtualizer.getVirtualItems();

  // Trigger keyset load-more when scrolling near the end of cached rows.
  useEffect(() => {
    const last = virtualItems.at(-1);
    if (!last) return;
    if (last.index >= tableRows.length - 15 && hasMore && !loading && !loadingMore) {
      void fetchPage(false);
    }
  }, [virtualItems, tableRows.length, hasMore, loading, loadingMore, fetchPage]);

  const footer = (
    <div className="flex w-full items-center gap-2">
      {batchMode ? (
        <>
          <Button
            type="button"
            variant="primary"
            disabled={pendingEdits.size === 0 || savingBatch}
            onClick={() => void handleSaveBatch()}>
            {savingBatch ? 'Saving…' : `Save (${pendingEdits.size})`}
          </Button>
          <Button type="button" disabled={savingBatch} onClick={() => void handleToggleBatchMode()}>
            Cancel batch
          </Button>
        </>
      ) : (
        <Button type="button" disabled={!canWrite} onClick={() => void handleToggleBatchMode()}>
          Batch mode (lock table)
        </Button>
      )}
      <span className="ms-auto text-meta text-muted-foreground">
        {rows.length}
        {total !== null ? ` / ${total}` : ''} rows
      </span>
    </div>
  );

  return (
    <>
      <FloatingWindow
        title={title}
        focusRequest={win.request}
        initial={{ x: 80, y: 60, width: 920, height: 580 }}
        onClose={handleRequestClose}
        footer={footer}>
        <div className="flex h-full min-h-0 flex-col gap-2 p-3">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Search rows"
              placeholder="Search rows…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-56"
            />

            <div className="ms-auto flex flex-wrap items-center gap-2">
              <Badge
                variant={wsStatus === 'connected' ? 'secondary' : 'outline'}
                data-testid="ws-status">
                {wsStatus === 'connected'
                  ? batchMode
                    ? 'Batch (locked)'
                    : 'Live (Autosave)'
                  : wsStatus}
              </Badge>
              <Badge
                variant="outline"
                data-testid="presence-badge"
                title={members.map((m) => m.email).join(', ')}>
                <Users className="mr-1 size-3" />
                {members.length}
              </Badge>
            </div>
          </div>

          {/* External lock banner */}
          {externalLock && (
            <div
              role="status"
              data-testid="lock-banner"
              className="flex items-center gap-2 rounded-sm border border-border bg-muted px-3 py-2 text-small text-foreground">
              <Lock className="size-4 shrink-0" />
              <span>
                Locked ({externalLock.scope}) by <strong>{externalLock.holder.email}</strong> — read
                only until released.
              </span>
            </div>
          )}

          {/* Invalid GID warning */}
          {identity && !identity.gidValid && (
            <div
              role="alert"
              className="rounded-sm border border-destructive/40 bg-destructive/10 px-3 py-2 text-small text-destructive">
              Editing disabled: source table has missing or duplicate <code>gid</code> values.
            </div>
          )}

          {/* Virtualized Grid */}
          <div
            ref={scrollRef}
            className="min-h-0 flex-1 overflow-auto rounded-sm border border-border bg-background">
            {loading && rows.length === 0 ? (
              <div className="flex h-full items-center justify-center text-small text-muted-foreground">
                Loading attribute table…
              </div>
            ) : (
              <table className="w-max min-w-full border-separate border-spacing-0 text-small">
                <thead className="sticky top-0 z-20 bg-background">
                  {table.getHeaderGroups().map((hg) => (
                    <tr key={hg.id}>
                      {hg.headers.map((header) => (
                        <th
                          key={header.id}
                          style={{ width: header.getSize() }}
                          className={cn(
                            'border-t-2 border-r border-b border-border bg-background px-2 py-2 text-left text-meta font-semibold last:border-r-0',
                            headerTypeAccent(header.column.id, columns),
                          )}>
                          {flexRender(header.column.columnDef.header, header.getContext())}
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {virtualItems.length > 0 && virtualItems[0] && virtualItems[0].start > 0 && (
                    <tr>
                      <td colSpan={tableColumns.length} style={{ height: virtualItems[0].start }} />
                    </tr>
                  )}
                  {virtualItems.map((vItem) => {
                    const row = tableRows[vItem.index];
                    if (!row) return null;
                    return (
                      <tr
                        key={row.id}
                        style={{ height: ROW_HEIGHT }}
                        className="border-b border-border/60 hover:bg-muted/30">
                        {row.getAllCells().map((cell) => (
                          <td
                            key={cell.id}
                            style={{
                              width: cell.column.getSize(),
                              maxWidth: cell.column.getSize(),
                            }}
                            className="border-r border-b border-border/50 p-0 last:border-r-0">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                  {virtualItems.length > 0 && (
                    <tr>
                      <td
                        colSpan={tableColumns.length}
                        style={{
                          height: Math.max(
                            0,
                            virtualizer.getTotalSize() - (virtualItems.at(-1)?.end ?? 0),
                          ),
                        }}
                      />
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </FloatingWindow>

      {geomEditGid !== null && (
        <GeometryMockDialog
          key={geomEditGid}
          open
          projectId={win.projectId}
          sourceId={win.sourceId}
          gid={geomEditGid}
          geomSimpleType={geomSimpleType}
          onSave={handleSaveGeomEdit}
          onCancel={handleCancelGeomEdit}
        />
      )}

      <Dialog open={loadError !== null} onOpenChange={(next) => !next && setLoadError(null)}>
        <DialogContent className="max-w-md" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>An error occurred</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <p role="alert" className="text-small text-destructive">
              {loadError}
            </p>
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={onClose}>
              Close
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                setLoadError(null);
                nextAfterGidRef.current = null;
                loadedCountRef.current = 0;
                void fetchPage(true);
              }}>
              Retry
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={discardConfirmOpen}
        onOpenChange={setDiscardConfirmOpen}
        title="Discard unsaved changes?"
        description={`You have ${pendingEdits.size} unsaved cell edit(s). Discarding will release the table lock.`}
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => void handleDiscardBatch()}
      />

      <ConfirmDialog
        open={closeConfirmOpen}
        onOpenChange={setCloseConfirmOpen}
        title="Close without saving?"
        description={`You have ${pendingEdits.size} unsaved cell edit(s). Closing will discard them and release the lock.`}
        confirmLabel="Close without saving"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => {
          setCloseConfirmOpen(false);
          onClose();
        }}
      />
    </>
  );
}
