// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export interface Section {
  id: string;
  label: string;
  /** A count or state beside the label in the rail (e.g. 5 rules). */
  aside?: React.ReactNode;
  /** Shown before the content: a short help line. */
  hint?: string;
  /** Controls on the right of the title (an "Auto style…" button). */
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export interface SectionedBodyProps {
  /** Accessible name of the navigation. */
  'aria-label': string;
  sections: readonly Section[];
  className?: string;
}

/**
 * A long editor as one scroll of titled sections, with a rail on the left
 * that shows where you are and jumps to a section (wide windows); in narrow
 * windows the rail becomes a row of links above. Sections are separated by
 * space and their title, not by boxes. Inside a `WindowBody fixed flush`.
 */
export function SectionedBody({ sections, className, 'aria-label': label }: SectionedBodyProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(sections[0]?.id ?? '');
  const ids = sections.map((s) => s.id).join('\n');

  // Scroll spy: the current section is the last one whose top passed the top third.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const spy = () => {
      const top = el.getBoundingClientRect().top + el.clientHeight / 3;
      let found = sections[0]?.id ?? '';
      for (const s of sections) {
        const node = el.querySelector<HTMLElement>(`[data-section="${CSS.escape(s.id)}"]`);
        if (node && node.getBoundingClientRect().top <= top) found = s.id;
      }
      // At the very end, the last section is the one read.
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2)
        found = sections.at(-1)?.id ?? found;
      setCurrent(found);
    };
    spy();
    el.addEventListener('scroll', spy, { passive: true });
    return () => el.removeEventListener('scroll', spy);
    // The sections' ids, not their content, decide the spy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const go = (id: string) => {
    const node = scroller.current?.querySelector<HTMLElement>(`[data-section="${CSS.escape(id)}"]`);
    if (!node) return;
    node.scrollIntoView({ block: 'start', behavior: 'smooth' });
    setCurrent(id);
    node.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
  };

  const link = (s: Section, inline: boolean) => (
    <a
      key={s.id}
      href={`#${s.id}`}
      aria-current={current === s.id ? 'location' : undefined}
      onClick={(e) => {
        e.preventDefault();
        go(s.id);
      }}
      className={cn(
        'flex items-center justify-between gap-2 rounded-sm px-2.5 text-small whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
        'aria-[current]:bg-accent aria-[current]:text-foreground',
        inline ? 'h-7' : 'h-8',
        focusRing,
      )}>
      <span className="truncate">{s.label}</span>
      {s.aside !== undefined && !inline && (
        <span className="text-meta text-muted-foreground tabular-nums">{s.aside}</span>
      )}
    </a>
  );

  return (
    <div data-slot="sectioned-body" className={cn('@container flex min-h-0 flex-1', className)}>
      <nav
        aria-label={label}
        className="hidden w-44 shrink-0 flex-col gap-0.5 overflow-y-auto py-5 ps-4 pe-2 @[560px]:flex">
        {sections.map((s) => link(s, false))}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <nav
          aria-label={label}
          className="flex shrink-0 gap-1 overflow-x-auto px-4 pt-3 pb-1 @[560px]:hidden">
          {sections.map((s) => link(s, true))}
        </nav>
        <div
          ref={scroller}
          className="flex min-h-0 flex-1 flex-col gap-9 overflow-y-auto px-6 pt-5 pb-16 @[560px]:ps-3">
          {sections.map((s) => (
            <section
              key={s.id}
              id={s.id}
              data-section={s.id}
              aria-labelledby={`${s.id}-title`}
              className="flex scroll-mt-5 flex-col gap-3">
              <div className="flex min-h-8 items-center justify-between gap-3">
                <h3 id={`${s.id}-title`} tabIndex={-1} className="text-title outline-none">
                  {s.label}
                </h3>
                {s.actions && <div className="flex items-center gap-2">{s.actions}</div>}
              </div>
              {s.hint && <p className="-mt-2 text-small text-muted-foreground">{s.hint}</p>}
              {s.children}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
