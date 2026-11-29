// SPDX-License-Identifier: GPL-3.0-or-later
// Building blocks of the gallery: inventory ids, sections, rows, static specimens.
import type * as React from 'react';

import { cn } from '@/lib/utils';

import type { SectionName } from './sections';

export function Section({ name, children }: { name: SectionName; children: React.ReactNode }) {
  return (
    <section data-gallery-section={name} className="flex flex-col gap-3 border-t pt-4">
      <h3 className="text-body">{name}</h3>
      {children}
    </section>
  );
}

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
