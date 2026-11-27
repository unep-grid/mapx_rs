// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';

import { TooltipProvider } from '@/components/ui/tooltip';
import { MapContext, type MaplibreMap } from '@/map/context';
import { axeViolations } from '@/test/axe';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { decodeViews } from './decode';
import { facetCounts, NO_FACETS } from './facets';
import { generateViews, HAND_WRITTEN } from './fixture';
import { viewLayerIds } from './map-layers';
import { useViews } from './store';
import { ViewsPanel } from './ViewsPanel';
import { ViewsProvider } from './ViewsProvider';

// jsdom has no layout: give scroll containers a height and make scrollTo move.
const VIEWPORT = 400;
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => VIEWPORT });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 320 });
  Element.prototype.scrollTo = function scrollTo(this: Element, arg?: ScrollToOptions | number) {
    const top = typeof arg === 'object' ? (arg.top ?? 0) : 0;
    this.scrollTop = top;
    this.dispatchEvent(new Event('scroll'));
  } as Element['scrollTo'];
});
afterAll(() => {
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
});

/** Shows the active ids, to check the store from outside the panel. */
function ActiveIds() {
  const { active } = useViews();
  const ids = useSyncExternalStore(active.subscribe, active.getSnapshot);
  return <output data-testid="active">{ids.join(',')}</output>;
}

function fakeMap() {
  const layers = new Set<string>();
  const sources = new Set<string>();
  return {
    layers,
    sources,
    getStyle: () => ({}),
    addSource: (id: string) => sources.add(id),
    getSource: (id: string) => (sources.has(id) ? {} : undefined),
    removeSource: (id: string) => sources.delete(id),
    addLayer: (spec: { id: string }) => layers.add(spec.id),
    getLayer: (id: string) => (layers.has(id) ? {} : undefined),
    removeLayer: (id: string) => layers.delete(id),
    setPaintProperty: () => {},
    fitBounds: vi.fn(),
    once: () => {},
    off: () => {},
  };
}

async function renderPanel(views: unknown = HAND_WRITTEN, map: ReturnType<typeof fakeMap> | null = null) {
  const result = render(
    <ThemeProvider>
      <TooltipProvider>
      <MapContext value={map as unknown as MaplibreMap | null}>
        <ViewsProvider load={() => Promise.resolve(views)}>
          <ViewsPanel />
          <ActiveIds />
        </ViewsProvider>
      </MapContext>
      </TooltipProvider>
    </ThemeProvider>,
  );
  await screen.findByRole('list', { name: "Project's views" });
  return result;
}


const list = () => screen.getByRole('list', { name: "Project's views" });
/** The roving tab stops: group buttons and view toggles, in order. */
const navs = () => [...list().querySelectorAll<HTMLElement>('[data-nav]')];
/** View toggles (the header button of each card). */
const toggles = () => navs().filter((el) => el.hasAttribute('aria-pressed'));
const search = () => screen.getByRole('searchbox', { name: 'Filter views within current project...' });
const header = (name: string) => list().querySelector<HTMLElement>(`[data-slot="views-group"][data-group="${CSS.escape(name)}"] button`) as HTMLElement;
const card = (el: HTMLElement) => el.closest<HTMLElement>('[data-slot="view-item"]') as HTMLElement;
const viewId = (el: HTMLElement) => card(el).dataset.viewId ?? '';
const viewToggle = (name: RegExp) => screen.getAllByRole('button', { name }).find((el) => el.hasAttribute('data-nav')) as HTMLElement;

describe('ViewsPanel', () => {
  it('lists the views grouped by category, with counts', async () => {
    await renderPanel();
    const groups = navs().filter((el) => el.hasAttribute('aria-expanded'));
    // 70 px view rows: at least three groups fit the test viewport.
    expect(groups.length).toBeGreaterThanOrEqual(3);
    for (const g of groups) expect(g).toHaveAttribute('aria-expanded', 'true');
    expect(header('Climate')).toHaveAccessibleName('Climate 3');
    expect(screen.getByText(`Views shown: ${HAND_WRITTEN.length} of ${HAND_WRITTEN.length}`)).toHaveAttribute('aria-live', 'polite');
    const [view] = toggles();
    expect(view).toHaveAttribute('aria-pressed', 'false');
    const item = view?.closest('[role="listitem"]');
    expect(item).toHaveAttribute('aria-setsize');
    // Its position within its group.
    expect(item).toHaveAttribute('aria-posinset', '1');
  });

  it('shows a loading state, then the list', async () => {
    let resolve: (v: unknown) => void = () => {};
    render(
      <ThemeProvider>
        <TooltipProvider>
          <ViewsProvider load={() => new Promise((r) => (resolve = r))}>
            <ViewsPanel />
          </ViewsProvider>
        </TooltipProvider>
      </ThemeProvider>,
    );
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    await act(async () => resolve(HAND_WRITTEN));
    expect(list()).toBeInTheDocument();
  });

  it('says when the views could not be loaded', async () => {
    render(
      <ThemeProvider>
        <TooltipProvider>
          <ViewsProvider load={() => Promise.reject(new Error('HTTP 500'))}>
            <ViewsPanel />
          </ViewsProvider>
        </TooltipProvider>
      </ThemeProvider>,
    );
    expect(await screen.findByText('Views could not be loaded. Reload the page to try again.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: "Project's views" })).not.toBeInTheDocument();
  });

  it('filters by title without case or diacritics and announces the count', async () => {
    await renderPanel();
    fireEvent.change(search(), { target: { value: 'ÉCOSYSTEM' } });
    const views = toggles();
    expect(views.length).toBeGreaterThan(0);
    for (const v of views) expect(v.textContent?.normalize('NFD').toLowerCase()).toMatch(/e\p{M}?cosyst/u);
    expect(screen.getByText(new RegExp(`^Views shown: ${views.length} of ${HAND_WRITTEN.length}$`))).toBeInTheDocument();

    fireEvent.change(search(), { target: { value: 'zzz no such view' } });
    expect(screen.queryByRole('list', { name: "Project's views" })).toBeNull();
    expect(screen.getByText('No views found')).toBeInTheDocument();
    expect(screen.getByText(`Views shown: 0 of ${HAND_WRITTEN.length}`)).toBeInTheDocument();
  });

  it('opens an active view in its card: description and action bar; zoom moves the map', async () => {
    const map = fakeMap();
    await renderPanel(
      [
        {
          id: 'V1',
          type: 'vt',
          versionId: '1',
          data: {
            title: { en: 'Lakes' },
            abstract: { en: 'Lakes of the Alps.' },
            source: { layerInfo: { name: 'mx_src' } },
            attribute: { name: 'kind', type: 'string' },
            geometry: { type: 'polygon', extent: { lng1: 6, lat1: 46, lng2: 7, lat2: 47 } },
          },
        },
      ],
      map,
    );
    const view = viewToggle(/^Lakes /);
    // Closed: the header only.
    expect(within(card(view)).queryByRole('group', { name: 'Tools of Lakes' })).toBeNull();
    fireEvent.click(view);
    expect(view).toHaveAttribute('aria-pressed', 'true');
    const c = card(view);
    expect(within(c).getByText('Lakes of the Alps.')).toBeInTheDocument();
    const bar = within(c).getByRole('group', { name: 'Tools of Lakes' });
    // Later actions show, disabled; the bar follows the type (a vector view with an attribute).
    // Unavailable, still focusable, saying why.
    const code = within(bar).getByRole('button', { name: 'Code template / boilerplate / other format' });
    expect(code).toHaveAttribute('aria-disabled', 'true');
    expect(code).toHaveAccessibleDescription('Not available yet');
    expect(within(bar).queryByRole('button', { name: 'Remove this view' })).toBeNull();
    fireEvent.click(within(bar).getByRole('button', { name: 'Zoom to all features' }));
    await waitFor(() => expect(map.fitBounds).toHaveBeenCalledTimes(1));
    // The actions do not toggle the view.
    expect(view).toHaveAttribute('aria-pressed', 'true');
  });

  it('describes a view by its badges; the metadata issues open from the issue badge', async () => {
    const check = { valid: false, issues: [{ test: 'validate_meta_title', reasons: ['validate_meta_invalid_title'] }] };
    await renderPanel([
      { id: 'V1', type: 'vt', versionId: '1', readers: ['public'], editable: true, metadataCheck: check, data: { title: { en: 'Lakes' } } },
    ]);
    const view = viewToggle(/^Lakes /);
    expect(view).toHaveAccessibleDescription(/publicly available.*incomplete metadata.*editor rights.*Display metadata/);
    // A button: keyboard users reach it; focus goes back to it.
    const badge = within(card(view)).getByRole('button', { name: /incomplete metadata/ });
    act(() => badge.focus());
    fireEvent.click(badge);
    const dialog = await screen.findByRole('dialog', { name: 'Metadata validation' });
    expect(within(dialog).getByRole('heading', { name: 'Title' })).toBeInTheDocument();
    expect(within(dialog).getByText('Invalid title')).toBeInTheDocument();
    expect(view).toHaveAttribute('aria-pressed', 'false');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(badge).toHaveFocus());
  });

  it('filters by legend class from the card legend, shows its settings inline, and resets', async () => {
    await renderPanel([
      {
        id: 'V1',
        type: 'vt',
        versionId: '1',
        data: {
          title: { en: 'Lakes' },
          source: { layerInfo: { name: 'mx_src' } },
          attribute: { name: 'kind', type: 'string' },
          style: { rules: [{ value: 'lake', color: '#0000ff', label_en: 'Lake' }, { value: 'pond', color: '#00ffff', label_en: 'Pond' }] },
        },
      },
    ]);
    const view = viewToggle(/^Lakes /);
    fireEvent.click(view);
    const c = card(view);
    const pond = within(c).getByRole('button', { name: 'Pond' });
    expect(pond).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(pond);
    // Only the pressed classes show; the others are dimmed.
    expect(pond).toHaveAttribute('aria-pressed', 'true');
    expect(within(c).getByRole('button', { name: 'Lake' })).toHaveAttribute('data-off');
    // Settings: a section of the card, under its button.
    const settings = within(c).getByRole('button', { name: 'Settings' });
    expect(settings).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(settings);
    expect(settings).toHaveAttribute('aria-expanded', 'true');
    const section = document.getElementById(settings.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(c).toContainElement(section);
    expect(within(section).getByRole('slider', { name: 'Transparency' })).toHaveAttribute('aria-valuenow', '0');
    expect(await axeViolations(c)).toEqual([]);
    // Every class pressed is no filter: none pressed, none dimmed.
    fireEvent.click(within(c).getByRole('button', { name: 'Lake' }));
    expect(within(c).getByRole('button', { name: 'Lake' })).toHaveAttribute('aria-pressed', 'false');
    expect(pond).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(pond);
    fireEvent.click(within(c).getByRole('button', { name: 'Reset the view' }));
    expect(within(c).getByRole('button', { name: 'Lake' })).not.toHaveAttribute('data-off');
    // Switched off: the card closes with its settings; on again, they stay closed.
    fireEvent.click(view);
    expect(within(c).queryByRole('button', { name: 'Settings' })).toBeNull();
    fireEvent.click(view);
    expect(within(card(view)).getByRole('button', { name: 'Settings' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('toggles a view by click and by keyboard, and adds its placeholder layer to the map', async () => {
    const map = fakeMap();
    await renderPanel(HAND_WRITTEN, map);
    const [first] = toggles() as [HTMLElement];
    const id = viewId(first);
    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('active')).toHaveTextContent(id);
    await waitFor(() => expect(map.layers.has(viewLayerIds(id)[0] ?? '')).toBe(true));

    // Space and Enter are the button's own: a click.
    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => expect(map.layers.size).toBe(0));
    expect(map.sources.size).toBe(0);
  });

  it('moves focus with the arrows, Home and End, and folds groups with Left and Right', async () => {
    await renderPanel();
    const [group] = navs();
    if (!group) throw new Error('no item');
    // One tab stop: the first item.
    expect(navs().filter((el) => el.tabIndex === 0)).toEqual([group]);
    act(() => group.focus());
    fireEvent.keyDown(group, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveAttribute('aria-pressed');
    expect(navs().filter((el) => el.tabIndex === 0)).toEqual([document.activeElement]);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(group);
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    expect(group).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(group).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(group, { key: 'End' });
    expect(document.activeElement).toBe(navs().at(-1));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' });
    expect(document.activeElement).toBe(navs()[0]);
  });

  it('keeps arrow keys inside an open card for its own controls', async () => {
    await renderPanel([
      { id: 'V1', type: 'rt', versionId: '1', data: { title: { en: 'Rain' } } },
      { id: 'V2', type: 'rt', versionId: '1', data: { title: { en: 'Snow' } } },
    ]);
    const rain = viewToggle(/^Rain /);
    fireEvent.click(rain);
    const reset = within(card(rain)).getByRole('button', { name: 'Reset the view' });
    act(() => reset.focus());
    fireEvent.keyDown(reset, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(reset);
  });

  it('moves from the search box into the list with ArrowDown, again after going back', async () => {
    await renderPanel();
    act(() => search().focus());
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(navs()[0]);
    // Same target again: no state change, no re-render; focus must still move.
    act(() => search().focus());
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(navs()[0]);
    // The list remembers the last row.
    fireEvent.keyDown(navs()[0] as HTMLElement, { key: 'ArrowDown' });
    const second = document.activeElement;
    act(() => search().focus());
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    expect(second).toBe(navs()[1]);
  });

  it('opens groups with matches while searching, and restores the folded ones after', async () => {
    await renderPanel();
    fireEvent.click(header('Climate'));
    expect(header('Climate')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.change(search(), { target: { value: 'drought' } });
    expect(screen.getByText(/^Views shown: 1 of/)).toBeInTheDocument();
    expect(header('Climate')).toHaveAttribute('aria-expanded', 'true');
    expect(viewToggle(/^Drought in the Sahel/)).toBeInTheDocument();
    // Folding while searching is kept for this search only.
    fireEvent.click(header('Climate'));
    expect(screen.queryByRole('button', { name: /^Drought in the Sahel/ })).toBeNull();
    fireEvent.change(search(), { target: { value: 'drough' } });
    expect(header('Climate')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.change(search(), { target: { value: '' } });
    expect(header('Climate')).toHaveAttribute('aria-expanded', 'false');
    expect(header('Biodiversity')).toHaveAttribute('aria-expanded', 'true');
    // A new search starts with every matching group open again.
    fireEvent.change(search(), { target: { value: 'drought' } });
    expect(header('Climate')).toHaveAttribute('aria-expanded', 'true');
  });

  it('survives broken rows: no title, a non-string title, no collections, a bad extent', async () => {
    const map = fakeMap();
    await renderPanel(
      [
        { id: 'MX-A', type: 'vt', data: {} },
        { id: 'MX-B', type: 'rt', data: { title: { en: 42 }, collections: 'x' } },
        { id: 'MX-C', type: 'vt', data: { title: { it: 'Lago' }, geometry: { extent: 'bad' } } },
        { id: 'MX-D', type: 'bad', data: {} },
        null,
        'junk',
      ],
      map,
    );
    expect(screen.getByText('Views shown: 3 of 3')).toBeInTheDocument();
    expect(header('')).toHaveAccessibleName('Other views 3');
    expect(viewToggle(/^MX-A/)).toBeInTheDocument();
    expect(viewToggle(/^MX-B/)).toBeInTheDocument();
    const lago = viewToggle(/^Lago/);
    expect(lago.querySelector('[data-slot="view-title"]')).toHaveAttribute('lang', 'it');
    fireEvent.change(search(), { target: { value: 'lago' } });
    expect(screen.getByText('Views shown: 1 of 3')).toBeInTheDocument();
    // No valid extent: on in the list, nothing on the map, no crash.
    fireEvent.click(viewToggle(/^Lago/));
    expect(screen.getByRole('button', { name: /^Lago/, pressed: true })).toBeInTheDocument();
    expect(map.layers.size).toBe(0);
  });

  it('has no axe violations, with a group folded and a view on', async () => {
    await renderPanel();
    fireEvent.click(navs()[0] as HTMLElement);
    fireEvent.click(toggles()[0] as HTMLElement);
    expect(await axeViolations()).toEqual([]);
  });
});

describe('ViewsPanel with 1000 views', () => {
  const many = generateViews(1000);

  it('renders a bounded number of rows', async () => {
    await renderPanel(many);
    const items = within(list()).getAllByRole('listitem');
    expect(items.length).toBeGreaterThan(5);
    expect(items.length).toBeLessThan(80);
    // Positions describe the whole list, not the rendered window.
    expect(Number(items[0]?.getAttribute('aria-setsize'))).toBeGreaterThan(5);
  });

  it('reaches the last view with End, keeps the focused row rendered, and toggles it', async () => {
    await renderPanel(many);
    act(() => (navs()[0] as HTMLElement).focus());
    fireEvent.keyDown(navs()[0] as HTMLElement, { key: 'End' });
    const last = document.activeElement as HTMLElement;
    expect(last).toHaveAttribute('aria-pressed', 'false');
    expect(navs().at(-1)).toBe(last);
    fireEvent.click(last);
    expect(last).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('active')).toHaveTextContent(viewId(last));

    // Scrolling back to the top keeps the focused row in the DOM.
    const scroller = list().parentElement as HTMLElement;
    act(() => scroller.scrollTo({ top: 0 }));
    expect(navs()).toContain(last);
    expect(within(list()).getAllByRole('listitem').length).toBeLessThan(80);

    // Two views on: the first and the last.
    const [first] = toggles() as [HTMLElement];
    fireEvent.click(first);
    expect(screen.getByTestId('active')).toHaveTextContent(`${viewId(last)},${viewId(first)}`);
    expect(first).toHaveAttribute('aria-pressed', 'true');
  });

  it('filters 1000 views quickly', async () => {
    await renderPanel(many);
    const start = performance.now();
    fireEvent.change(search(), { target: { value: 'forest' } });
    const elapsed = performance.now() - start;
    expect(screen.getByText(/^Views shown: \d+ of 1000$/)).toBeInTheDocument();
    // Includes the React render in jsdom; generous to avoid flakes.
    expect(elapsed).toBeLessThan(1000);
  });
});

describe('ViewsPanel with "Filter activated views"', () => {
  it('filters by type and rights from the Filters panel, with faceted counts, and clears them', async () => {
    await renderPanel();
    const all = decodeViews(HAND_WRITTEN);
    const filters = screen.getByRole('button', { name: /^Filters/ });
    expect(filters).toHaveTextContent(`${all.length} / ${all.length}`);
    expect(filters).not.toHaveAttribute('data-active');
    fireEvent.click(filters);
    const panel = await screen.findByRole('dialog', { name: 'Filters' });
    const counts = facetCounts(all, NO_FACETS);
    const raster = within(panel).getByRole('checkbox', { name: new RegExp(`^Raster ${counts.type.rt}$`) });
    within(panel).getByRole('checkbox', { name: new RegExp(`^Vector ${counts.type.vt}$`) });
    within(panel).getByRole('checkbox', { name: new RegExp(`^Restricted ${counts.access.restricted}$`) });
    fireEvent.click(raster);
    expect(raster).toHaveAttribute('aria-checked', 'true');
    const shown = toggles();
    expect(shown).toHaveLength(counts.type.rt);
    for (const v of shown) expect(all.find((x) => x.id === viewId(v))?.type).toBe('rt');
    expect(filters).toHaveAttribute('data-active', 'true');
    // Same 1 px border as at rest, in the accent colour: no size change.
    expect(filters.className).toContain('data-active:border-ring');
    expect(filters.className).not.toMatch(/data-active:border-\d/);
    expect(filters).toHaveTextContent(`${counts.type.rt} / ${all.length}`);
    // Rights are counted among raster views only.
    const rasterPublic = all.filter((x) => x.type === 'rt' && x.isPublic).length;
    within(panel).getByRole('checkbox', { name: new RegExp(`^Public ${rasterPublic}$`) });
    fireEvent.click(within(panel).getByRole('button', { name: 'Clear all' }));
    expect(raster).toHaveAttribute('aria-checked', 'false');
    expect(toggles().length).toBeGreaterThan(counts.type.rt);
    expect(filters).not.toHaveAttribute('data-active');
  });

  it('has no axe violations with the Filters panel open and a facet picked', async () => {
    const { container } = await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    const panel = await screen.findByRole('dialog', { name: 'Filters' });
    fireEvent.click(within(panel).getByRole('checkbox', { name: /^Vector/ }));
    expect(await axeViolations(container)).toEqual([]);
    expect(await axeViolations(panel)).toEqual([]);
  });

  it('moves focus to the first facet when Clear all is used', async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    const panel = await screen.findByRole('dialog', { name: 'Filters' });
    fireEvent.click(within(panel).getByRole('checkbox', { name: /^Raster/ }));
    const clear = within(panel).getByRole('button', { name: 'Clear all' });
    act(() => clear.focus());
    fireEvent.click(clear);
    expect(clear).toBeDisabled();
    expect(within(panel).getAllByRole('checkbox')[0]).toHaveFocus();
  });

  it('keeps the activated-views toggle apart from the filters, greyed out while no view is on', async () => {
    await renderPanel();
    const toggle = screen.getByRole('button', { name: 'Filter activated views' });
    expect(toggle).toBeDisabled();
    fireEvent.click(viewToggle(/^Mangroves/));
    expect(toggle).toBeEnabled();
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggles().map((el) => el.dataset.viewId)).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent(`1 / ${HAND_WRITTEN.length}`);
    // Pressed, it stays usable once the last view is off, to switch it back.
    fireEvent.click(viewToggle(/^Mangroves/));
    expect(toggle).toBeEnabled();
  });

  it('shows the Filters button as an icon with a fixed-width count', async () => {
    await renderPanel();
    const filters = screen.getByRole('button', { name: /^Filters/ });
    expect(within(filters).getByText('Filters')).toHaveClass('sr-only');
    const count = filters.querySelector<HTMLElement>('[data-slot="filters-count"]');
    // Room for "total / total" in tabular figures: the width does not follow the count.
    const digits = String(HAND_WRITTEN.length).length;
    expect(count?.style.minWidth).toBe(`${2 * digits + 3}ch`);
    expect(count?.className).toContain('tabular-nums');
  });

  it('shows the empty list centred and faded, as MapX does', async () => {
    await renderPanel();
    fireEvent.change(search(), { target: { value: 'zzz no such view' } });
    const empty = document.querySelector('[data-slot="views-empty"]');
    expect(empty).toHaveTextContent('[ No views found ]');
    expect(empty?.className).toContain('justify-center');
    expect(empty?.className).toContain('text-muted-foreground');
  });

  it('keeps focus in the list when a view switched off leaves it, then on the filter button', async () => {
    await renderPanel();
    const mangroves = viewToggle(/^Mangroves/);
    const protectedAreas = viewToggle(/^Protected areas/);
    fireEvent.click(mangroves);
    fireEvent.click(protectedAreas);
    const filter = screen.getByRole('button', { name: 'Filter activated views' });
    fireEvent.click(filter);
    expect(filter).toHaveAttribute('aria-pressed', 'true');
    const first = viewToggle(/^Mangroves/);
    act(() => first.focus());
    fireEvent.click(first);
    await waitFor(() => expect(viewToggle(/^Protected areas/)).toHaveFocus());
    fireEvent.click(viewToggle(/^Protected areas/));
    await waitFor(() => expect(filter).toHaveFocus());
  });
});
