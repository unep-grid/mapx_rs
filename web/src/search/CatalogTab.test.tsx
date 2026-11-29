// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { axeViolations } from '@/test/axe';
import {
  createActiveViews,
  createTemporaryViews,
  ViewsContext,
  type ViewsState,
} from '@/views/store';

import { NO_FILTERS } from './catalog';
import { CatalogTab, yearBounds } from './CatalogTab';

const PAGE = {
  hits: [
    {
      id: 'V1',
      type: 'vt',
      title: '\u0002Water\u0003 quality',
      abstract: 'Rivers',
      project: { id: 'P', title: 'World' },
      keywords: ['water', 'pollution'],
      gemet: ['lake'],
      places: ['CHE', 'm49_150'],
      years: [2010, 2022],
    },
  ],
  total: 1,
  facets: {
    types: { vt: 1 },
    keywords: { water: 1, pollution: 1 },
    gemet: { lake: 1 },
    places: { CHE: 1, m49_150: 1 },
  },
  places: { CHE: 'Switzerland', m49_150: 'Europe' },
};

/** The views context of a test: no open project unless given. */
const base = (over: Partial<ViewsState> = {}) =>
  ({
    metadata: { open: vi.fn() },
    active: createActiveViews(),
    temporary: createTemporaryViews(),
    views: [],
    project: null,
    ...over,
  }) as unknown as ViewsState;

function setup() {
  const fetchFn = vi.fn(async (url: string) => new Response(url && JSON.stringify(PAGE)));
  vi.stubGlobal('fetch', fetchFn);
  const open = vi.fn();
  render(
    <ViewsContext value={base({ metadata: { open } } as unknown as Partial<ViewsState>)}>
      <CatalogTab />
    </ViewsContext>,
  );
  /** The query string of the last search. */
  const last = () => new URL(String(fetchFn.mock.calls.at(-1)?.[0]), 'http://x').searchParams;
  return { fetchFn, open, last };
}

afterEach(() => vi.unstubAllGlobals());

describe('CatalogTab', () => {
  it('shows a result as legacy: title marked, actions, keywords, places, type and years', async () => {
    const { open } = setup();
    const card = await screen.findByRole('article', { name: 'Water quality' });
    expect(within(card).getByText('Water').tagName).toBe('MARK');
    expect(within(card).getByRole('link', { name: 'Direct link' })).toHaveAttribute(
      'href',
      expect.stringContaining('viewsOpen=V1'),
    );
    fireEvent.click(within(card).getByRole('button', { name: 'Metadata' }));
    expect(open).toHaveBeenCalledWith('P\nV1');
    for (const name of [
      'water',
      'pollution',
      'lake',
      'Switzerland',
      'Europe',
      'Vector',
      'From 2010',
      'Until 2022',
    ]) {
      expect(within(card).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false');
    }
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('filters by a chip of a result, again removes it', async () => {
    const { last } = setup();
    const card = await screen.findByRole('article', { name: 'Water quality' });
    fireEvent.click(within(card).getByRole('button', { name: 'Switzerland' }));
    await waitFor(() => expect(last().getAll('place')).toEqual(['CHE']));
    expect(within(card).getByRole('button', { name: 'Switzerland' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(within(card).getByRole('button', { name: 'From 2010' }));
    await waitFor(() => expect(last().get('from')).toBe('2010'));
    fireEvent.click(within(card).getByRole('button', { name: 'Switzerland' }));
    await waitFor(() => expect(last().getAll('place')).toEqual([]));
    // The filters button says how many are on; Clear drops them.
    expect(
      screen.getByRole('button', { name: 'Advanced filtering options (1)' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(last().get('from')).toBeNull());
  });

  it('filters from the advanced options: facets with counts, regions apart from countries', async () => {
    const { last } = setup();
    await screen.findByRole('article', { name: 'Water quality' });
    fireEvent.click(screen.getByRole('button', { name: 'Advanced filtering options' }));
    const panel = screen.getByRole('region', { name: 'Advanced filtering options' });
    fireEvent.click(within(panel).getByRole('checkbox', { name: /pollution/ }));
    await waitFor(() => expect(last().getAll('keyword')).toEqual(['pollution']));
    expect(within(panel).getByRole('group', { name: 'Region' })).toHaveTextContent('Europe');
    expect(within(panel).getByRole('group', { name: 'Country' })).toHaveTextContent('Switzerland');
    expect(
      within(panel)
        .getAllByRole('slider')
        .map((s) => s.getAttribute('aria-label')),
    ).toEqual(['Start year', 'End year']);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('keeps years from cards in range and in order', () => {
    const year = new Date().getFullYear();
    expect(yearBounds(1800, null, NO_FILTERS)).toEqual({ from: null, to: null });
    expect(yearBounds(2010, 3000, NO_FILTERS)).toEqual({ from: 2010, to: null });
    // A start past the end set before: the end goes.
    expect(yearBounds(2020, 2015, { ...NO_FILTERS, to: 2015 })).toEqual({ from: 2020, to: null });
    // An end before the start set before: the start goes.
    expect(yearBounds(2020, 2015, { ...NO_FILTERS, from: 2020 })).toEqual({ from: null, to: 2015 });
    expect(yearBounds(2000, year - 1, NO_FILTERS)).toEqual({ from: 2000, to: year - 1 });
  });

  it('asks the next page where the server says and shows a view once', async () => {
    const hit = PAGE.hits[0];
    const pages = [
      { ...PAGE, total: 3, next: 2, hits: [hit] },
      // The next page repeats a view (the index changed between pages).
      { ...PAGE, total: 3, next: 3, hits: [hit, { ...hit, id: 'V2', title: 'Second' }] },
    ];
    let call = 0;
    const fetchFn = vi.fn(
      async (url: string) => new Response(url && JSON.stringify(pages[Math.min(call++, 1)])),
    );
    vi.stubGlobal('fetch', fetchFn);
    render(
      <ViewsContext value={base()}>
        <CatalogTab />
      </ViewsContext>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Show more results' }));
    await screen.findByRole('article', { name: 'Second' });
    expect(new URL(String(fetchFn.mock.calls[1]?.[0]), 'http://x').searchParams.get('offset')).toBe(
      '2',
    );
    expect(screen.getAllByRole('article', { name: 'Water quality' })).toHaveLength(1);
    // Everything shown: no more button.
    expect(screen.queryByRole('button', { name: 'Show more results' })).toBeNull();
  });

  it('frees "Show more" when a new query drops the page on its way', async () => {
    const first = { ...PAGE, total: 3, next: 1 };
    // The page asked by "more" never answers until aborted.
    const fetchFn = vi.fn((url: string, init?: RequestInit) =>
      url.includes('offset=1')
        ? new Promise<Response>((_, reject) =>
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            ),
          )
        : Promise.resolve(new Response(JSON.stringify(first))),
    );
    vi.stubGlobal('fetch', fetchFn);
    render(
      <ViewsContext value={base()}>
        <CatalogTab />
      </ViewsContext>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Show more results' }));
    expect(screen.getByRole('button', { name: 'Show more results' })).toBeDisabled();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'lakes' } });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Show more results' })).toBeEnabled(),
    );
  });

  it('activates a view of the catalog in the open project as a temporary view, and off again', async () => {
    const fetchFn = vi.fn(async (url: string) =>
      url.startsWith('/api/projects/R/views/V1')
        ? new Response(
            JSON.stringify({
              view: {
                id: 'V1',
                type: 'vt',
                versionId: '1',
                projectId: 'P',
                readers: ['public'],
                data: { title: { en: 'Water quality' } },
              },
            }),
          )
        : new Response(JSON.stringify(PAGE)),
    );
    vi.stubGlobal('fetch', fetchFn);
    const views = base({ project: 'R' });
    // As the provider does for the project shown.
    views.temporary.setProject('R');
    render(
      <ViewsContext value={views}>
        <CatalogTab />
      </ViewsContext>,
    );
    const card = await screen.findByRole('article', { name: 'Water quality' });
    const toggle = within(card).getByRole('button', { name: 'Activate this view' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'true'));
    expect(views.temporary.getSnapshot().map((v) => [v.id, v.temporary])).toEqual([['V1', true]]);
    expect(views.active.getSnapshot()).toEqual(['V1']);
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'false'));
  });

  it('offers no activation without an open project', async () => {
    setup();
    const card = await screen.findByRole('article', { name: 'Water quality' });
    expect(within(card).queryByRole('button', { name: 'Activate this view' })).toBeNull();
  });

  it('adds nothing when another project is shown before the view arrives', async () => {
    let answer: (r: Response) => void = () => {};
    const fetchFn = vi.fn((url: string) =>
      url.startsWith('/api/projects/R/views/V1')
        ? new Promise<Response>((r) => (answer = r))
        : Promise.resolve(new Response(JSON.stringify(PAGE))),
    );
    vi.stubGlobal('fetch', fetchFn);
    const views = base({ project: 'R' });
    views.temporary.setProject('R');
    render(
      <ViewsContext value={views}>
        <CatalogTab />
      </ViewsContext>,
    );
    const card = await screen.findByRole('article', { name: 'Water quality' });
    const toggle = within(card).getByRole('button', { name: 'Activate this view' });
    fireEvent.click(toggle);
    // Busy: still focusable, not disabled.
    await waitFor(() => expect(toggle).toHaveAttribute('aria-busy', 'true'));
    expect(toggle).not.toBeDisabled();
    views.temporary.setProject('S');
    answer(
      new Response(JSON.stringify({ view: { id: 'V1', type: 'vt', versionId: '1', data: {} } })),
    );
    await waitFor(() => expect(toggle).not.toHaveAttribute('aria-busy'));
    expect(views.temporary.getSnapshot()).toEqual([]);
    expect(views.active.getSnapshot()).toEqual([]);
  });
});
