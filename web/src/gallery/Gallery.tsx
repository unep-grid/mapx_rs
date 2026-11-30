// SPDX-License-Identifier: GPL-3.0-or-later
// MapX UI Gallery at /gallery (docs/ui-gallery.md): the grammar of the
// interface, one entry per library element, built from the library itself.
// Side panel of entries over a quiet surface, as the app floats its panels
// over the map; each example drawn in the light and the dark MapX theme,
// its code below it. `#<id>` opens an entry, `#sheet` every example at once
// (the contact sheet the e2e checks), no hash the overview.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { ListGroup, ListLink } from '@/components/list-button';
import { Panel } from '@/components/panel';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/theme/ThemeToggle';

import { GALLERY_GROUPS, type GalleryStatus } from './entry';
import { ENTRIES, exampleSource, type RegisteredEntry } from './registry';
import { STAGE_THEMES, ThemeColumn, themeName } from './theme-column';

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

function Stage({ entry, exampleId }: { entry: RegisteredEntry; exampleId: string }) {
  const ex = entry.examples.find((x) => x.id === exampleId);
  if (!ex) return null;
  const code = exampleSource(entry.source, ex.id);
  return (
    <section aria-labelledby={`ex-${entry.id}-${ex.id}`} className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h3 id={`ex-${entry.id}-${ex.id}`} className="text-body">
          {ex.title}
        </h3>
        {ex.note && <p className="text-small text-muted-foreground">{ex.note}</p>}
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        {STAGE_THEMES.map((theme) => (
          <ThemeColumn
            key={theme}
            theme={theme}
            label={`${ex.title}, ${themeName(theme)}`}
            className="shadow-sm">
            {ex.render()}
          </ThemeColumn>
        ))}
      </div>
      {code && (
        <Panel
          collapsible
          defaultOpen={false}
          title="Code"
          headingLevel={4}
          className="shadow-none">
          <pre className="max-h-96 overflow-auto text-meta leading-relaxed">
            <code>{code}</code>
          </pre>
        </Panel>
      )}
    </section>
  );
}

function Definitions({ title, items }: { title: string; items: readonly [string, string][] }) {
  if (items.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-title">{title}</h2>
      <dl className="grid grid-cols-[minmax(8rem,max-content)_1fr] gap-x-6 gap-y-2 text-body">
        {items.map(([term, text]) => (
          <div key={term} className="contents">
            <dt className="font-mono text-small">{term}</dt>
            <dd className="text-muted-foreground">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Bullets({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <section className={cn(cardClass, 'flex flex-col gap-2 p-4')}>
      <h2 className="text-body">{title}</h2>
      <ul className="flex list-disc flex-col gap-1 ps-5 text-body text-muted-foreground">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </section>
  );
}

function EntryPage({ entry }: { entry: RegisteredEntry }) {
  return (
    <article aria-labelledby="entry-title" className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="entry-title" tabIndex={-1} className="text-title outline-hidden">
            {entry.name}
          </h1>
          <StatusBadge status={entry.status} />
        </div>
        <p className="max-w-[70ch] text-body text-muted-foreground">{entry.purpose}</p>
        <p className="text-small text-muted-foreground">
          <code className="font-mono">web/src/{entry.file}</code>
          {entry.board && <> — board {entry.board}</>}
        </p>
      </header>
      <section
        aria-label="Decision"
        className="flex max-w-[80ch] flex-col gap-1 border-s-4 border-ring ps-4">
        <p className="text-body">{entry.decision.choice}</p>
        <p className="text-small text-muted-foreground">Why: {entry.decision.why}</p>
      </section>
      <div className="grid gap-3 md:grid-cols-2">
        <Bullets title="Use for" items={entry.use} />
        <Bullets title="Do not use for" items={entry.dontUse} />
      </div>
      <section aria-label="Examples" className="flex flex-col gap-8">
        {entry.examples.map((ex) => (
          <Stage key={ex.id} entry={entry} exampleId={ex.id} />
        ))}
      </section>
      <Definitions title="Variants" items={(entry.variants ?? []).map((v) => [v.name, v.when])} />
      <Definitions title="Anatomy" items={(entry.anatomy ?? []).map((a) => [a.part, a.role])} />
      <section className="flex flex-col gap-2">
        <h2 className="text-title">Accessibility</h2>
        <ul className="flex list-disc flex-col gap-1 ps-5 text-body text-muted-foreground">
          {entry.a11y.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </section>
      {entry.tokens?.length ? (
        <p className="text-small text-muted-foreground">
          Tokens:{' '}
          {entry.tokens.map((t, i) => (
            <span key={t}>
              {i > 0 && ', '}
              <code className="font-mono">{t}</code>
            </span>
          ))}
        </p>
      ) : null}
    </article>
  );
}

function Overview() {
  return (
    <article aria-labelledby="entry-title" className="flex max-w-[80ch] flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 id="entry-title" tabIndex={-1} className="text-title outline-hidden">
          MapX UI Gallery
        </h1>
        <p className="text-body text-muted-foreground">
          Every element the MapX interface is built from: what it is for, when not to use it, and
          how it looks in the light and the dark theme.
        </p>
      </header>
      <ul className="flex list-disc flex-col gap-1 ps-5 text-body">
        <li>Screens use only these elements. A missing one is added here first, then used.</li>
        <li>
          No element is restyled or copied in a feature: one window, one action button, one header
          button.
        </li>
        <li>
          Migrating elements name their target in the decision; deprecated ones stay out of new
          code.
        </li>
        <li>
          The same entries generate <code className="font-mono">docs/ui-gallery.md</code>, the text
          agents read before any UI work.
        </li>
      </ul>
      {GALLERY_GROUPS.map((group) => {
        const inGroup = ENTRIES.filter((e) => e.group === group);
        if (inGroup.length === 0) return null;
        return (
          <section key={group} className="flex flex-col gap-2">
            <h2 className="text-title">{group}</h2>
            <ListGroup title={`${group} elements`} className="[&>h3]:sr-only">
              {inGroup.map((e) => (
                <ListLink key={e.id} href={`#${e.id}`}>
                  <EntryLabel entry={e} purpose />
                </ListLink>
              ))}
            </ListGroup>
          </section>
        );
      })}
    </article>
  );
}

/** Every example of every entry, in a light and a dark column. */
function Sheet() {
  return (
    <article aria-labelledby="entry-title" className="flex flex-col gap-4">
      <h1 id="entry-title" tabIndex={-1} className="text-title outline-hidden">
        Contact sheet
      </h1>
      <div className="grid gap-4 xl:grid-cols-2">
        {STAGE_THEMES.map((theme) => (
          <ThemeColumn key={theme} theme={theme} className="flex flex-col gap-6 shadow-sm">
            {ENTRIES.map((e) => (
              <section
                key={e.id}
                data-gallery-entry={e.id}
                className="flex flex-col gap-3 border-t pt-4">
                <h2 className="text-body">{e.name}</h2>
                {e.examples.map((ex) => (
                  <div key={ex.id} className="flex flex-col gap-2">
                    <p className="text-meta text-muted-foreground">{ex.title}</p>
                    {ex.render()}
                  </div>
                ))}
              </section>
            ))}
          </ThemeColumn>
        ))}
      </div>
    </article>
  );
}

export function Gallery() {
  const hash = useHash();
  const entry = useMemo(() => ENTRIES.find((e) => e.id === hash), [hash]);
  const first = useRef(true);
  useEffect(() => {
    document.title = `${entry?.name ?? (hash === 'sheet' ? 'Contact sheet' : 'Overview')} — MapX UI Gallery`;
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
        <div className="flex flex-col gap-2">
          <p className="text-title">MapX UI Gallery</p>
          <ThemeToggle className="self-start" />
        </div>
        <Nav current={entry ? entry.id : hash === 'sheet' ? 'sheet' : ''} />
      </aside>
      <main id="gallery-main" className="min-w-0 flex-1 overflow-y-auto px-2 pb-16">
        <div className="mx-auto max-w-[110rem] py-4">
          {entry ? <EntryPage entry={entry} /> : hash === 'sheet' ? <Sheet /> : <Overview />}
        </div>
      </main>
    </div>
  );
}
