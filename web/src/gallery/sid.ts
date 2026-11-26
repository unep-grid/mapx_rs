// SPDX-License-Identifier: GPL-3.0-or-later
import { ALL_STATE_IDS } from './sections';

const known = new Set(ALL_STATE_IDS);

/** Marks a sample with its inventory id (sections.ts); unknown ids fail fast. */
export function sid(id: string): { 'data-state-id': string } {
  if (!known.has(id)) throw new Error(`gallery: state id ${id} is not in sections.ts`);
  return { 'data-state-id': id };
}
