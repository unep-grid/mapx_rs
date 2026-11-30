// SPDX-License-Identifier: GPL-3.0-or-later
// Building blocks of catalog examples: labelled rows, static previews of
// open surfaces, state ids (`data-state-id`, what e2e targets) and forced
// interaction states.
import { useId } from 'react';
import type * as React from 'react';

import { cn } from '@/lib/utils';

import { forced, type ForcedState } from './force-state';

export { forced };

/** A labelled row of samples. */
export function Row({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-meta text-muted-foreground">{label}</p>
      <div className={cn('flex flex-wrap items-center gap-3', className)}>{children}</div>
    </div>
  );
}

/**
 * Static picture of an open floating surface, built from the component's own
 * classes. Hidden from assistive technology and inert: the live control next
 * to it is the accessible one.
 */
export function Specimen({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div aria-hidden="true" inert className={cn('flex flex-wrap items-start gap-3', className)}>
      {children}
    </div>
  );
}

/** Marks a sample with its state id (unique within a theme column). */
export const sid = (id: string): { 'data-state-id': string } => ({ 'data-state-id': id });

/** Interaction states drawn for controls. */
export const INTERACTION_STATES = ['rest', 'hover', 'active', 'focus', 'disabled'] as const;
export type Interaction = (typeof INTERACTION_STATES)[number];

/** The state to force for a sample; rest and disabled are real states. */
export function forcedState(state: Interaction): ForcedState | undefined {
  return state === 'rest' || state === 'disabled'
    ? undefined
    : state === 'focus'
      ? 'focus-visible'
      : state;
}

/** A control with its label after it (checkbox, switch). */
export function LabelledControl({
  label,
  state,
  children,
}: {
  label: string;
  state: string;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2" {...sid(state)}>
      {children(id)}
      <label htmlFor={id} className="text-small">
        {label}
      </label>
    </div>
  );
}
