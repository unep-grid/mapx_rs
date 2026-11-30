// SPDX-License-Identifier: GPL-3.0-or-later
// Shared types for the multi-user source attribute & geometry table editor.

export type SimpleColumnType =
  'integer' | 'number' | 'boolean' | 'date' | 'timestamp' | 'json' | 'string';

export interface SourceColumn {
  name: string;
  pgType: string;
  simpleType: SimpleColumnType;
  nullable: boolean;
  editable: boolean;
}

export type GeomStatus = 'present' | 'empty' | 'null';

export interface SourceRow {
  gid: number;
  __mx_geom_status?: GeomStatus;
  [column: string]: unknown;
}

export interface LockHolder {
  sessionId: string;
  userId: number;
  email: string;
  expiresAt: string;
}

export interface SourceLocks {
  table: LockHolder | null;
  geometry: LockHolder | null;
}

export interface SourceIdentity {
  exists: boolean;
  hasGid: boolean;
  gidValid: boolean;
  rowCount: number;
  hasGeom: boolean;
  geomColumn: string | null;
  geomType: string | null;
  geomSimpleType: 'point' | 'line' | 'polygon' | null;
  srid: number | null;
}

export interface SourceTablePageResponse {
  sourceId: string;
  type: string;
  title: Record<string, string>;
  geometryEditAllowed: boolean;
  identity?: SourceIdentity;
  locks: SourceLocks;
  columns: SourceColumn[];
  rows: SourceRow[];
  total: number | null;
  hasGeom: boolean;
  geomType: string | null;
  geomSimpleType: 'point' | 'line' | 'polygon' | null;
  srid: number | null;
  nextAfterGid: number | null;
}

export interface SourceFeatureResponse {
  gid: number;
  attributes: Record<string, unknown>;
  hasGeom: boolean;
  geomStatus: GeomStatus | null;
  geom: Record<string, unknown> | null;
  bbox: [number, number, number, number] | null;
}

export interface EditableSourceItem {
  id: string;
  type: string;
  title: Record<string, string>;
  geometryEditAllowed: boolean;
}

export interface RoomMember {
  sessionId: string;
  userId: number;
  email: string;
}

export interface CellPatch {
  gid: number;
  column: string;
  value: unknown;
}

export interface GeomPatch {
  gid: number;
  geomStatus: GeomStatus;
  bbox: [number, number, number, number] | null;
}

export type LockScope = 'table' | 'geometry';

export type WsConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'closed';

/**
 * Pluggable interface for editing one feature's geometry.
 * Slice 2 uses `GeometryMockDialog` (GeoJSON editor); M6 will swap in the
 * interactive map Draw adapter behind this exact same contract.
 */
export interface GeometryEditorProps {
  open: boolean;
  projectId: string;
  sourceId: string;
  gid: number;
  geomSimpleType: 'point' | 'line' | 'polygon' | null;
  onSave: (geojson: Record<string, unknown> | null) => Promise<void>;
  onCancel: () => void;
}
