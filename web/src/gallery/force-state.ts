// SPDX-License-Identifier: GPL-3.0-or-later

/** Interaction states the gallery draws at rest. */
export type ForcedState = 'hover' | 'active' | 'focus-visible';

export interface ForcedStateProps {
  'data-force-state'?: ForcedState;
}

/**
 * Props that draw an element (and its descendants) in `state` at rest.
 * Inside `[data-gallery]` only, `index.css` extends the `hover`, `active` and
 * `focus-visible` variants to `[data-force-state]`, so the sample uses the
 * component's own utilities and cannot drift from them.
 */
export function forced(state: ForcedState | undefined): ForcedStateProps {
  return state ? { 'data-force-state': state } : {};
}
