// SPDX-License-Identifier: GPL-3.0-or-later

/** Interaction states the gallery renders statically. */
export type ForcedState = 'hover' | 'active' | 'focus-visible';

/**
 * The utilities of `classes` that apply in `state`, without their variant
 * prefix (`hover:bg-primary-hover` gives `bg-primary-hover`). Appended to a
 * component's classes, they show that state at rest, from the component's own
 * classes, so the gallery cannot drift from the real styles.
 */
export function forceState(classes: string, state: ForcedState): string {
  const prefix = `${state}:`;
  return classes
    .split(/\s+/)
    .filter((c) => c.startsWith(prefix))
    .map((c) => c.slice(prefix.length))
    .join(' ');
}
