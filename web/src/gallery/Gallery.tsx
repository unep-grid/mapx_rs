// SPDX-License-Identifier: GPL-3.0-or-later
// MapX UI Gallery at /gallery (docs/ui-gallery.md): the grammar of the
// interface, one entry per library element, built from the library itself.
// A side panel of entries over the quiet ground, as the app floats its
// panels over the map; the page in one theme at a time (the sun / moon
// button). Each entry reads top to bottom in the same order: what it is for,
// when to use it, examples with their code, anatomy, variants,
// accessibility, tokens, decision. `#<id>` opens an entry, `#sheet` every
// example at once, no hash the overview.
import { Moon, Sun } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { IconButton } from '@/components/icon-button';
import { ListGroup, ListLink } from '@/components/list-button';
import { Panel } from '@/components/panel';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';
import { useTheme } from '@/theme/useTheme';

import { GALLERY_GROUPS, type GalleryExample, type GalleryStatus } from './entry';
import { ENTRIES, exampleSource, type RegisteredEntry } from './registry';

const subscribe = (l: () => void) => {
  window.addEventListener('hashchange', l);
  return () => window.removeEventListener('hashchange', l);
};
/** The entry id in the hash (ids are plain: no decoding, a bad escape cannot throw). */
const readHash = () => window.location.hash.replace(/^#/, '');
const useHash = (): string => useSyncExternalStore(subscribe, readHash, () => '');

const STATUS: Record<
  GalleryStatus,
  { label: string; variant: 'default' | 'secondary' | 'destructive' }
> = {
  stable: { label: 'Stable', variant: 'default' },
  migrating: { label: 'Migrating', variant: 'secondary' },
  deprecated: { label: 'Deprecated', variant: 'destructive' },
};

function StatusBadge({ status }: { status: GalleryStatus }) {
  const s = STATUS[status];
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

/** An entry's name in a list, its status next to it unless stable. */
function EntryLabel({ entry, purpose = false }: { entry: RegisteredEntry; purpose?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate">
        {entry.name}
        {purpose && <span className="text-muted-foreground"> — {entry.purpose}</span>}
      </span>
      {entry.status !== 'stable' && <StatusBadge status={entry.status} />}
    </span>
  );
}

/** The page theme: light or dark (the sun / moon of the gallery). */
function ThemeSwitch() {
  const { theme, toggle } = useTheme();
  return (
    <IconButton
      aria-label="Dark theme"
      aria-pressed={theme.dark}
      variant="outline"
      title={theme.dark ? 'Dark theme (on)' : 'Dark theme (off)'}
      onClick={() => toggle('dark')}>
      {theme.dark ? <Moon /> : <Sun />}
    </IconButton>
  );
}

function Nav({ current }: { current: string }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = ENTRIES.filter(
    (e) => !q || e.name.toLowerCase().includes(q) || e.purpose.toLowerCase().includes(q),
  );
  return (
    <nav aria-label="Gallery" className="flex min-h-0 flex-1 flex-col gap-3">
      <Input
        type="search"
        aria-label="Filter the gallery"
        placeholder="Filter the gallery"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pe-1">
        <ListGroup title="Gallery">
          <ListLink href="#" aria-current={current === '' ? 'page' : undefined}>
            Overview
          </ListLink>
          <ListLink href="#sheet" aria-current={current === 'sheet' ? 'page' : undefined}>
            Contact sheet
          </ListLink>
        </ListGroup>
        {GALLERY_GROUPS.map((group) => {
          const inGroup = shown.filter((e) => e.group === group);
          if (inGroup.length === 0) return null;
          return (
            <ListGroup key={group} title={group}>
              {inGroup.map((e) => (
                <ListLink
                  key={e.id}
                  href={`#${e.id}`}
                  aria-current={current === e.id ? 'page' : undefined}>
                  <EntryLabel entry={e} />
                </ListLink>
              ))}
            </ListGroup>
          );
        })}
        {shown.length === 0 && (
          <p role="status" className="text-small text-muted-foreground">
            Nothing matches “{query}”.
          </p>
        )}
      </div>
    </nav>
  );
}

/** One example: its title, the live sample on a card, its code below. */
function Example({ entry, ex }: { entry: RegisteredEntry; ex: GalleryExample }) {
  const titleId = `ex-${entry.id}-${ex.id}`;
  const code = exampleSource(entry.source, ex.id);
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h3 id={titleId} className="text-body">
          {ex.title}
        </h3>
        {ex.note && <p className="text-small text-muted-foreground">{ex.note}</p>}
      </div>
      <div
        role="region"
        aria-label={`${ex.title}, sample`}
        className={cn(cardClass, 'relative min-w-0 p-5')}>
        {ex.render()}
      </div>
      {code && (
        <Panel
          collapsible
          defaultOpen={false}
          title="Code"
          headingLevel={4}
          className="shadow-none">
          <pre className="max-h-96 overflow-auto text-meta">
            <code>{code}</code>
          </pre>
        </Panel>
      )}
    </section>
  );
}

/** A titled part of an entry page (h2). */
function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="border-b border-border pb-1 text-title">{title}</h2>
      {children}
    </section>
  );
}

function Terms({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <dl className="grid grid-cols-[minmax(8rem,max-content)_1fr] gap-x-6 gap-y-2 text-body">
      {items.map(([term, text]) => (
        <div key={term} className="contents">
          <dt className="font-mono text-small">{term}</dt>
          <dd className="text-muted-foreground">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function Bullets({ items }: { items: readonly string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1 ps-5 text-body text-muted-foreground">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  );
}

function EntryPage({ entry }: { entry: RegisteredEntry }) {
  return (
    <article aria-labelledby="entry-title" className="flex max-w-[64rem] flex-col gap-10">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="entry-title" tabIndex={-1} className="text-title outline-hidden">
            {entry.name}
          </h1>
          <StatusBadge status={entry.status} />
        </div>
        <p className="max-w-[70ch] text-body">{entry.purpose}</p>
        <p className="text-small text-muted-foreground">
          <code className="font-mono">web/src/{entry.file}</code>
          {entry.board && <> — board {entry.board}</>}
        </p>
      </header>
      <Part title="Usage">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <h3 className="text-body">Use for</h3>
            <Bullets items={entry.use} />
          </div>
          <div className="flex flex-col gap-1.5">
            <h3 className="text-body">Do not use for</h3>
            <Bullets items={entry.dontUse} />
          </div>
        </div>
      </Part>
      <Part title="Examples">
        <div className="flex flex-col gap-8">
          {entry.examples.map((ex) => (
            <Example key={ex.id} entry={entry} ex={ex} />
          ))}
        </div>
      </Part>
      {entry.anatomy?.length ? (
        <Part title="Anatomy">
          <Terms items={entry.anatomy.map((a) => [a.part, a.role] as const)} />
        </Part>
      ) : null}
      {entry.variants?.length ? (
        <Part title="Variants">
          <Terms items={entry.variants.map((v) => [v.name, v.when] as const)} />
        </Part>
      ) : null}
      <Part title="Accessibility">
        <Bullets items={entry.a11y} />
      </Part>
      {entry.tokens?.length ? (
        <Part title="Tokens">
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            {entry.tokens.map((t) => (
              <code key={t} className="font-mono text-small text-muted-foreground">
                {t}
              </code>
            ))}
          </p>
        </Part>
      ) : null}
      <Part title="Decision">
        <div className="flex max-w-[80ch] flex-col gap-1 border-s-4 border-ring ps-4">
          <p className="text-body">{entry.decision.choice}</p>
          <p className="text-small text-muted-foreground">Why: {entry.decision.why}</p>
        </div>
      </Part>
    </article>
  );
}

function Overview() {
  return (
    <article aria-labelledby="entry-title" className="flex max-w-[64rem] flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 id="entry-title" tabIndex={-1} className="text-title outline-hidden">
          MapX UI Gallery
        </h1>
        <p className="max-w-[70ch] text-body text-muted-foreground">
          Every element the MapX interface is built from: what it is for, when not to use it, how it
          looks and behaves. Switch the theme with the sun / moon button.
        </p>
      </header>
      <Part title="Rules">
        <Bullets
          items={[
            'Screens use only these elements. A missing one is added here first, then used.',
            'No element is restyled or copied in a feature: one window, one action button, one header button.',
            'Migrating elements name their target in the decision; deprecated ones stay out of new code.',
            'The same entries generate docs/ui-gallery.md, the text agents read before any UI work.',
          ]}
        />
      </Part>
      {GALLERY_GROUPS.map((group) => {
        const inGroup = ENTRIES.filter((e) => e.group === group);
        if (inGroup.length === 0) return null;
        return (
          <Part key={group} title={group}>
            <ListGroup title={`${group} elements`} className="[&>h3]:sr-only">
              {inGroup.map((e) => (
                <ListLink key={e.id} href={`#${e.id}`}>
                  <EntryLabel entry={e} purpose />
                </ListLink>
              ))}
            </ListGroup>
          </Part>
        );
      })}
    </article>
  );
}

/** Every example of every entry on one page. */
function Sheet() {
  return (
    <article aria-labelledby="entry-title" className="flex max-w-[64rem] flex-col gap-10">
      <h1 id="entry-title" tabIndex={-1} className="text-title outline-hidden">
        Contact sheet
      </h1>
      {GALLERY_GROUPS.map((group) => {
        const inGroup = ENTRIES.filter((e) => e.group === group);
        if (inGroup.length === 0) return null;
        return (
          <Part key={group} title={group}>
            <div className="flex flex-col gap-8">
              {inGroup.map((e) => (
                <section key={e.id} data-gallery-entry={e.id} className="flex flex-col gap-3">
                  <h3 className="text-body">
                    <a href={`#${e.id}`} className="text-link">
                      {e.name}
                    </a>
                  </h3>
                  {e.examples.map((ex) => (
                    <div
                      key={ex.id}
                      role="region"
                      aria-label={`${e.name}: ${ex.title}`}
                      className={cn(cardClass, 'relative flex min-w-0 flex-col gap-2 p-5')}>
                      <p className="text-meta text-muted-foreground">{ex.title}</p>
                      {ex.render()}
                    </div>
                  ))}
                </section>
              ))}
            </div>
          </Part>
        );
      })}
    </article>
  );
}

const pageName = (entry: RegisteredEntry | undefined, hash: string) =>
  entry?.name ?? (hash === 'sheet' ? 'Contact sheet' : 'Overview');

export function Gallery() {
  const hash = useHash();
  const entry = useMemo(() => ENTRIES.find((e) => e.id === hash), [hash]);
  const first = useRef(true);
  useEffect(() => {
    document.title = `${pageName(entry, hash)} — MapX UI Gallery`;
    const main = document.getElementById('gallery-main');
    if (main) main.scrollTop = 0;
    // Navigated (not the first load): the reader goes on at the new page's title.
    if (first.current) first.current = false;
    else document.getElementById('entry-title')?.focus();
  }, [entry, hash]);
  return (
    <div
      data-gallery=""
      className="flex h-svh gap-4 bg-muted p-[15px] text-foreground max-md:h-auto max-md:flex-col">
      <aside
        className={cn(cardClass, 'flex shrink-0 flex-col gap-3 p-3 md:w-72 max-md:max-h-[50svh]')}
        aria-label="MapX UI Gallery">
        <div className="flex items-center justify-between gap-2">
          <p className="text-title">MapX UI Gallery</p>
          <ThemeSwitch />
        </div>
        <Nav current={entry ? entry.id : hash === 'sheet' ? 'sheet' : ''} />
      </aside>
      <main id="gallery-main" className="min-w-0 flex-1 overflow-y-auto px-2 pb-16">
        <div className="py-4">
          {entry ? <EntryPage entry={entry} /> : hash === 'sheet' ? <Sheet /> : <Overview />}
        </div>
      </main>
    </div>
  );
}
