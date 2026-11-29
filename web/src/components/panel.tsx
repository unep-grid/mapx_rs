// SPDX-License-Identifier: GPL-3.0-or-later
import { ChevronDown } from 'lucide-react';
import { Collapsible } from 'radix-ui';
import { useId } from 'react';
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export interface PanelProps extends Omit<React.ComponentProps<'section'>, 'title'> {
  /** Visible heading; also the accessible name of the region. */
  title: React.ReactNode;
  /** Controls at the end of the header (icon buttons, menus). */
  actions?: React.ReactNode;
  /** Let the user fold the body away; the title becomes the toggle. */
  collapsible?: boolean;
  /** Controlled open state of a collapsible panel. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Heading level in the page outline. */
  headingLevel?: 2 | 3 | 4;
  /** Extra classes for the body (e.g. `min-h-0 overflow-auto` in a height-capped panel). */
  bodyClassName?: string;
}

/**
 * A titled surface: header (title and actions) over a body. Rendered as a
 * named region, so it shows in the landmark list (map side panels, TASK-13).
 */
export function Panel({
  title,
  actions,
  collapsible = false,
  open,
  defaultOpen = true,
  onOpenChange,
  headingLevel = 2,
  bodyClassName,
  className,
  children,
  ...props
}: PanelProps) {
  const headingId = useId();
  const Heading = `h${headingLevel}` as const;
  const surface = cn(
    'group flex flex-col rounded-lg border bg-card text-card-foreground shadow-md',
    className,
  );
  const headerClass =
    'flex min-h-11 items-center gap-2 border-b px-(--mx-space-gutter) py-1.5 group-data-[state=closed]:border-b-0';
  const titleClass = 'flex-1 text-body';
  const bodyClass = cn('p-(--mx-space-gutter)', bodyClassName);
  const actionBar = actions ? <div className="flex items-center gap-1">{actions}</div> : null;

  if (!collapsible) {
    return (
      <section data-slot="panel" aria-labelledby={headingId} className={surface} {...props}>
        <header className={headerClass}>
          <Heading id={headingId} className={titleClass}>
            {title}
          </Heading>
          {actionBar}
        </header>
        <div className={bodyClass}>{children}</div>
      </section>
    );
  }

  return (
    <Collapsible.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange} asChild>
      <section data-slot="panel" aria-labelledby={headingId} className={surface} {...props}>
        <header className={headerClass}>
          <Heading className={titleClass}>
            <Collapsible.Trigger
              id={headingId}
              className={cn(
                'flex min-h-6 w-full items-center gap-1.5 rounded-sm text-start',
                focusRing,
              )}>
              <ChevronDown
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=closed]:-rotate-90 rtl:group-data-[state=closed]:rotate-90"
              />
              {title}
            </Collapsible.Trigger>
          </Heading>
          {actionBar}
        </header>
        <Collapsible.Content className={bodyClass}>{children}</Collapsible.Content>
      </section>
    </Collapsible.Root>
  );
}
