// SPDX-License-Identifier: GPL-3.0-or-later
// WebSocket client for multi-user source attribute & geometry editing.
// Handles request/response correlation, lock heartbeats (60s), exponential
// backoff reconnect, and revision-based resync notifications.

import type {
  CellPatch,
  GeomPatch,
  LockScope,
  RoomMember,
  SourceLocks,
  SourceRow,
  WsConnectionStatus,
} from './types';

export interface GeomValidationReport {
  total: number;
  valid: number;
  invalid: number;
  nullCount: number;
  emptyCount: number;
  samples: { gid: number; reason: string }[];
}

export interface JoinedPayload {
  sessionId: string;
  sourceId: string;
  revision: number;
  geometryEditAllowed: boolean;
  members: RoomMember[];
  locks: SourceLocks;
}

export interface PatchesAppliedPayload {
  revision: number;
  bySessionId: string;
  byEmail: string;
  cells: CellPatch[];
  geom: GeomPatch | null;
}

export interface EditSessionHandlers {
  onStatus: (status: WsConnectionStatus) => void;
  onJoined: (payload: JoinedPayload, resyncNeeded: boolean) => void;
  onMembersChanged: (members: RoomMember[]) => void;
  onLocksChanged: (locks: SourceLocks) => void;
  onPatchesApplied: (payload: PatchesAppliedPayload) => void;
  onSchemaChanged: (op: string) => void;
  onRowAdded: (row: SourceRow) => void;
  onRowsRemoved: (gids: number[]) => void;
  onResyncRequired: (revision: number) => void;
}

interface PendingRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: number;
}

const HEARTBEAT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 15_000;

export class SourceEditSession {
  private ws: WebSocket | null = null;
  private closed = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private reqSeq = 0;
  private pending = new Map<string, PendingRequest>();
  private lastRevision: number | null = null;
  private heldScopes = new Set<LockScope>();
  private readonly projectId: string;
  private readonly sourceId: string;
  private readonly handlers: EditSessionHandlers;

  constructor(projectId: string, sourceId: string, handlers: EditSessionHandlers) {
    this.projectId = projectId;
    this.sourceId = sourceId;
    this.handlers = handlers;
    this.connect();
  }

  private wsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/api/projects/${encodeURIComponent(this.projectId)}/sources/${encodeURIComponent(this.sourceId)}/edit/ws`;
  }

  private connect(): void {
    if (this.closed) return;
    this.handlers.onStatus(this.reconnectAttempt === 0 ? 'connecting' : 'reconnecting');
    const ws = new WebSocket(this.wsUrl());
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.handlers.onStatus('connected');
      this.startHeartbeat();
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws || typeof event.data !== 'string') return;
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(event.data) as Record<string, unknown>;
      } catch {
        return;
      }
      this.handleMessage(data);
    });

    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this.stopHeartbeat();
      this.rejectAllPending(new Error('WebSocket disconnected'));
      this.heldScopes.clear();
      if (this.closed) {
        this.handlers.onStatus('closed');
        return;
      }
      this.handlers.onStatus('reconnecting');
      const delay = Math.min(1000 * 2 ** this.reconnectAttempt, 10_000);
      this.reconnectAttempt += 1;
      this.reconnectTimer = window.setTimeout(() => {
        this.reconnectTimer = null;
        this.connect();
      }, delay);
    });
  }

  private handleMessage(data: Record<string, unknown>): void {
    const type = data.type;
    if (type === 'ack') {
      const reqId = typeof data.requestId === 'string' ? data.requestId : null;
      if (reqId) {
        const p = this.pending.get(reqId);
        if (p) {
          window.clearTimeout(p.timer);
          this.pending.delete(reqId);
          p.resolve(data);
        }
      }
      return;
    }
    if (type === 'error') {
      const reqId = typeof data.requestId === 'string' ? data.requestId : null;
      const msg = typeof data.message === 'string' ? data.message : 'Server error';
      if (reqId) {
        const p = this.pending.get(reqId);
        if (p) {
          window.clearTimeout(p.timer);
          this.pending.delete(reqId);
          p.reject(new Error(msg));
        }
      }
      return;
    }
    if (type === 'joined') {
      const rev = typeof data.revision === 'number' ? data.revision : 1;
      const resyncNeeded = this.lastRevision !== null && this.lastRevision !== rev;
      this.lastRevision = rev;
      this.handlers.onJoined(data as unknown as JoinedPayload, resyncNeeded);
      return;
    }
    if (type === 'member_joined' || type === 'member_left') {
      if (Array.isArray(data.members)) {
        this.handlers.onMembersChanged(data.members as RoomMember[]);
      }
      return;
    }
    if (type === 'lock_changed') {
      if (data.locks && typeof data.locks === 'object') {
        this.handlers.onLocksChanged(data.locks as SourceLocks);
      }
      return;
    }
    if (type === 'patches_applied') {
      const payload = data as unknown as PatchesAppliedPayload;
      this.lastRevision = payload.revision;
      this.handlers.onPatchesApplied(payload);
      return;
    }
    if (type === 'schema_changed') {
      if (typeof data.revision === 'number') this.lastRevision = data.revision;
      this.handlers.onSchemaChanged(typeof data.op === 'string' ? data.op : 'schema');
      return;
    }
    if (type === 'row_added') {
      if (typeof data.revision === 'number') this.lastRevision = data.revision;
      if (data.row && typeof data.row === 'object') {
        this.handlers.onRowAdded(data.row as SourceRow);
      }
      return;
    }
    if (type === 'rows_removed') {
      if (typeof data.revision === 'number') this.lastRevision = data.revision;
      if (Array.isArray(data.gids)) {
        this.handlers.onRowsRemoved(data.gids as number[]);
      }
      return;
    }
    if (type === 'resync_required') {
      const rev = typeof data.revision === 'number' ? data.revision : 0;
      this.lastRevision = rev;
      this.handlers.onResyncRequired(rev);
    }
  }

  private sendRequest(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Not connected to editing session'));
    }
    const requestId = `req-${++this.reqSeq}`;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error('Request timed out'));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(requestId, { resolve, reject, timer });
      this.ws?.send(JSON.stringify({ ...payload, requestId }));
    });
  }

  async acquireLock(scope: LockScope): Promise<SourceLocks> {
    const res = await this.sendRequest({ type: 'lock_acquire', scope });
    this.heldScopes.add(scope);
    return res.locks as SourceLocks;
  }

  async releaseLock(scope: LockScope): Promise<SourceLocks> {
    this.heldScopes.delete(scope);
    const res = await this.sendRequest({ type: 'lock_release', scope });
    return res.locks as SourceLocks;
  }

  async updateCells(updates: CellPatch[]): Promise<CellPatch[]> {
    const res = await this.sendRequest({ type: 'update_cells', updates });
    return (res.cells as CellPatch[]) ?? [];
  }

  async updateGeom(gid: number, geom: Record<string, unknown> | null): Promise<GeomPatch> {
    const res = await this.sendRequest({ type: 'update_geom', gid, geom });
    return res.geom as GeomPatch;
  }

  async addColumn(column: string, pgType: string): Promise<void> {
    await this.sendRequest({ type: 'add_column', column, pgType });
  }

  async renameColumn(from: string, to: string): Promise<void> {
    await this.sendRequest({ type: 'rename_column', from, to });
  }

  async duplicateColumn(from: string, to: string): Promise<void> {
    await this.sendRequest({ type: 'duplicate_column', from, to });
  }

  async removeColumn(column: string): Promise<void> {
    await this.sendRequest({ type: 'remove_column', column });
  }

  async addRow(geom: Record<string, unknown> | null = null): Promise<SourceRow> {
    const res = await this.sendRequest({ type: 'add_row', geom });
    return res.row as SourceRow;
  }

  async removeRows(gids: number[]): Promise<number[]> {
    const res = await this.sendRequest({ type: 'remove_rows', gids });
    const deleted = res.deleted as { gids?: number[] } | undefined;
    return deleted?.gids ?? [];
  }

  async validateGeom(): Promise<GeomValidationReport> {
    const res = await this.sendRequest({ type: 'validate_geom' });
    return res.report as GeomValidationReport;
  }

  async repairGeom(): Promise<number> {
    const res = await this.sendRequest({ type: 'repair_geom' });
    const data = res.data as { repaired?: number } | undefined;
    return data?.repaired ?? 0;
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      this.ws.send(JSON.stringify({ type: 'ping' }));
      for (const scope of this.heldScopes) {
        this.ws.send(JSON.stringify({ type: 'lock_refresh', scope }));
      }
    }, HEARTBEAT_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private rejectAllPending(err: Error): void {
    for (const [, p] of this.pending) {
      window.clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
  }

  close(): void {
    this.closed = true;
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.rejectAllPending(new Error('Editing session closed'));
    this.heldScopes.clear();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.handlers.onStatus('closed');
  }
}
