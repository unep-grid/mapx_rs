// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * MapX UI Gallery at /gallery — the single live oracle for MapX UI components
 * and themes. Renders every library component on one scrollable page with a
 * sticky Theme Studio bar (all 8 MapX themes + dark/tree/water flags) and a
 * live MapxStyle basemap preview.
 */
import { useEffect, useState } from 'react';

import { ListGroup, ListLink } from '@/components/list-button';
import { Panel } from '@/components/panel';
import { Badge } from '@/components/ui/badge';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';

import { GALLERY_GROUPS, type GalleryStatus } from './entry';
import { ENTRIES, type RegisteredEntry } from './registry';
import { ThemesSection } from './ThemesSection';
import { ThemeStudioBar } from './ThemeStudioBar';

const STATUS: Record<
  GalleryStatus,
  { label: string; variant: 'default' | 'secondary' | 'destructive' }
> = {
  stable: { label: 'Stable', variant: 'default' },
  migrating: { label: 'Migrating', variant: 'secondary' },
  deprecated: { label: 'Deprecated', variant: 'destructive' },
};

function StatusBadge({ status }: { status: GalleryStatus }) {
  if (status === 'stable') return null;
  const s = STATUS[status];
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

function EntrySection({ entry }: { entry: RegisteredEntry }) {
  const headingId = `heading-${entry.id}`;
  return (
    <article
      id={entry.id}
      data-gallery-entry={entry.id}
      aria-labelledby={headingId}
      className="flex scroll-mt-20 flex-col gap-3">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={headingId} className="text-body">
            {entry.name}
          </h3>
          <StatusBadge status={entry.status} />
        </div>
        <code className="font-mono text-meta text-muted-foreground">web/src/{entry.file}</code>
      </header>
      <p className="max-w-[75ch] text-small text-muted-foreground">{entry.purpose}</p>

      <div className="flex flex-col gap-4">
        {entry.examples.map((ex) => (
          <div
            key={ex.id}
            role="region"
            aria-label={`${entry.name}: ${ex.title}`}
            className={cn(cardClass, 'relative flex min-w-0 flex-col gap-2.5 p-5')}>
            <div className="flex flex-col gap-0.5">
              <p className="text-small text-foreground">{ex.title}</p>
              {ex.note && <p className="text-meta text-muted-foreground">{ex.note}</p>}
            </div>
            {ex.render()}
          </div>
        ))}
      </div>

      <Panel
        collapsible
        defaultOpen={false}
        title="Guidance & decision"
        headingLevel={4}
        className="shadow-none">
        <div className="grid gap-4 text-small md:grid-cols-2">
          <div className="flex flex-col gap-1">
            <p className="text-foreground">Use for</p>
            <ul className="list-disc space-y-0.5 ps-5 text-muted-foreground">
              {entry.use.map((u) => (
                <li key={u}>{u}</li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-foreground">Do not use for</p>
            <ul className="list-disc space-y-0.5 ps-5 text-muted-foreground">
              {entry.dontUse.map((u) => (
                <li key={u}>{u}</li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-3 flex flex-col gap-1 border-s-2 border-ring ps-3 text-small">
          <p className="text-foreground">{entry.decision.choice}</p>
          <p className="text-meta text-muted-foreground">Why: {entry.decision.why}</p>
        </div>
      </Panel>
    </article>
  );
}

export function Gallery() {
  const [query, setQuery] = useState('');

  useEffect(() => {
    document.title = 'MapX UI Gallery';
  }, []);

  const q = query.trim().toLowerCase();
  const matches = (e: RegisteredEntry) =>
    !q ||
    e.name.toLowerCase().includes(q) ||
    e.purpose.toLowerCase().includes(q) ||
    e.group.toLowerCase().includes(q) ||
    e.file.toLowerCase().includes(q);

  const visibleEntries = ENTRIES.filter(matches);
  const showThemes = !q || 'themes map basemap classic color tree water dark light'.includes(q);

  return (
    <div
      data-gallery=""
      className="flex min-h-svh flex-col gap-4 bg-muted p-[15px] text-foreground">
      <ThemeStudioBar query={query} onQueryChange={setQuery} />

      <div className="flex min-h-0 flex-1 items-start gap-4 max-md:flex-col">
        <aside
          aria-label="Gallery sections"
          className={cn(
            cardClass,
            'sticky top-18 flex max-h-[calc(100svh-5.5rem)] shrink-0 flex-col gap-3 overflow-y-auto p-3 md:w-64 max-md:static max-md:max-h-none max-md:w-full',
          )}>
          <nav aria-label="Gallery navigation" className="flex flex-col gap-3">
            {showThemes && (
              <ListGroup title="Themes">
                <ListLink href="#themes-and-map">Themes &amp; Map</ListLink>
              </ListGroup>
            )}
            {GALLERY_GROUPS.map((group) => {
              const inGroup = visibleEntries.filter((e) => e.group === group);
              if (inGroup.length === 0) return null;
              return (
                <ListGroup key={group} title={group}>
                  {inGroup.map((e) => (
                    <ListLink key={e.id} href={`#${e.id}`}>
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate">{e.name}</span>
                        <StatusBadge status={e.status} />
                      </span>
                    </ListLink>
                  ))}
                </ListGroup>
              );
            })}
          </nav>
        </aside>

        <main id="gallery-main" className="min-w-0 flex-1 pb-24">
          <div className="mx-auto flex max-w-[68rem] flex-col gap-12">
            <h1 className="sr-only">MapX UI Gallery</h1>

            {showThemes && <ThemesSection />}

            {GALLERY_GROUPS.map((group) => {
              const inGroup = visibleEntries.filter((e) => e.group === group);
              if (inGroup.length === 0) return null;
              const groupId = `group-${group.toLowerCase().replace(/\s+/g, '-')}`;
              return (
                <section
                  key={group}
                  id={groupId}
                  aria-labelledby={`${groupId}-title`}
                  className="flex scroll-mt-20 flex-col gap-8">
                  <h2 id={`${groupId}-title`} className="border-b border-border pb-1 text-title">
                    {group}
                  </h2>
                  {inGroup.map((entry) => (
                    <EntrySection key={entry.id} entry={entry} />
                  ))}
                </section>
              );
            })}

            {!showThemes && visibleEntries.length === 0 && (
              <p role="status" className="text-body text-muted-foreground">
                Nothing matches “{query}”.
              </p>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
