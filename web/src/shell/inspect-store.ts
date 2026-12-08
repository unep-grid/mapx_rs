// SPDX-License-Identifier: GPL-3.0-or-later
// Reactive store for map click feature inspection results, shared between
// FeatureInfo (map click listener) and Dashboard (FeatureInspectWidget).
import type { InspectedViewBlock, Point } from './inspect';

export interface InspectSnapshot {
  /** Monotonic sequence number incremented on each new map click. */
  seq: number;
  point: Point;
  blocks: readonly InspectedViewBlock[];
}

export interface InspectStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): InspectSnapshot | null;
  /** Replaces the current inspection with a new click result (returns its seq). */
  set(point: Point, blocks: readonly InspectedViewBlock[]): number;
  /** Updates one view block asynchronously (e.g. WMS GetFeatureInfo resolved) if `seq` is still current. */
  updateBlock(
    seq: number,
    viewId: string,
    updater: (prev: InspectedViewBlock) => InspectedViewBlock | null,
  ): void;
  /** Keeps only blocks for views still active. */
  retainViews(activeIds: ReadonlySet<string>): void;
  /** Clears the current inspection. */
  clear(): void;
}

export function createInspectStore(): InspectStore {
  let state: InspectSnapshot | null = null;
  let seq = 0;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const l of listeners) l();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    set(point, blocks) {
      seq += 1;
      state = blocks.length > 0 ? { seq, point, blocks } : null;
      emit();
      return seq;
    },
    updateBlock(targetSeq, viewId, updater) {
      if (!state || state.seq !== targetSeq) return;
      const nextBlocks: InspectedViewBlock[] = [];
      for (const b of state.blocks) {
        if (b.viewId !== viewId) {
          nextBlocks.push(b);
          continue;
        }
        const updated = updater(b);
        if (updated) nextBlocks.push(updated);
      }
      state = nextBlocks.length > 0 ? { ...state, blocks: nextBlocks } : null;
      emit();
    },
    retainViews(activeIds) {
      if (!state) return;
      const kept = state.blocks.filter((b) => activeIds.has(b.viewId));
      if (kept.length === state.blocks.length) return;
      state = kept.length > 0 ? { ...state, blocks: kept } : null;
      emit();
    },
    clear() {
      if (!state) return;
      state = null;
      emit();
    },
  };
}

export const inspectStore = createInspectStore();
