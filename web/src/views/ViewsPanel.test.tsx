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
  await screen.findByRole('tree');
  return result;
}

const items = () => screen.getAllByRole('treeitem');
const search = () => screen.getByRole('searchbox', { name: 'Filter views within current project...' });
const header = (name: string) => items().find((el) => el.getAttribute('aria-level') === '1' && el.dataset.group === name) as HTMLElement;

/** Every rendered view sits in a `group` owned by the rendered header of its category. */
function expectOwned(): number {
  const tree = screen.getByRole('tree');
  const leaves = within(tree).getAllByRole('treeitem').filter((el) => el.getAttribute('aria-level') === '2');
  for (const leaf of leaves) {
    const group = leaf.parentElement as HTMLElement;
    expect(group).toHaveAttribute('role', 'group');
    const owner = tree.querySelector<HTMLElement>(`[aria-owns="${group.id}"]`);
    expect(owner).toHaveAttribute('role', 'treeitem');
    expect(owner).toHaveAttribute('aria-level', '1');
    expect(owner?.dataset.group).toBe(leaf.dataset.group);
    // The header comes before its group in the DOM.
    expect(owner?.compareDocumentPosition(group) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  }
  return leaves.length;
}

describe('ViewsPanel', () => {
  it('lists the views grouped by category, with counts', async () => {
    await renderPanel();
    const groups = items().filter((el) => el.getAttribute('aria-level') === '1');
    // 70 px view rows: at least three groups fit the test viewport.
    expect(groups.length).toBeGreaterThanOrEqual(3);
    for (const g of groups) expect(g).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('tree')).toHaveAttribute('aria-multiselectable', 'true');
    expect(expectOwned()).toBeGreaterThan(0);
    expect(header('Climate')).toHaveAccessibleName('Climate 3');
    expect(screen.getByText(`Views shown: ${HAND_WRITTEN.length} of ${HAND_WRITTEN.length}`)).toHaveAttribute('aria-live', 'polite');
    const view = items().find((el) => el.getAttribute('aria-level') === '2');
    expect(view).toHaveAttribute('aria-checked', 'false');
    expect(view).toHaveAttribute('aria-setsize');
    expect(view).toHaveAttribute('aria-posinset', '1');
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
    expect(screen.getByRole('tree')).toBeInTheDocument();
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
    expect(screen.queryByRole('tree')).not.toBeInTheDocument();
  });

  it('filters by title without case or diacritics and announces the count', async () => {
    await renderPanel();
    fireEvent.change(search(), { target: { value: 'ÉCOSYSTEM' } });
    const views = items().filter((el) => el.getAttribute('aria-level') === '2');
    expect(views.length).toBeGreaterThan(0);
    for (const v of views) expect(v.textContent?.normalize('NFD').toLowerCase()).toMatch(/e\p{M}?cosyst/u);
    expect(screen.getByText(new RegExp(`^Views shown: ${views.length} of ${HAND_WRITTEN.length}$`))).toBeInTheDocument();

    fireEvent.change(search(), { target: { value: 'zzz no such view' } });
    expect(screen.queryByRole('tree')).toBeNull();
    expect(screen.getByText('No views found')).toBeInTheDocument();
    expect(screen.getByText(`Views shown: 0 of ${HAND_WRITTEN.length}`)).toBeInTheDocument();
  });

  it('offers the view tools in a context menu, and zooms to the view', async () => {
    const map = fakeMap();
    await renderPanel(HAND_WRITTEN, map);
    const first = items().find((el) => el.getAttribute('aria-level') === '2') as HTMLElement;
    expect(first).toHaveAccessibleDescription(/Shift\+F10/);
    fireEvent.contextMenu(first);
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Display metadata' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Zoom to all features' }));
    await waitFor(() => expect(map.fitBounds).toHaveBeenCalledTimes(1));
    // The menu does not toggle the view.
    expect(first).toHaveAttribute('aria-checked', 'false');
  });

  it('describes a view by its badges; the metadata issues open from the badge and the menu, without toggling', async () => {
    const check = { valid: false, issues: [{ test: 'validate_meta_title', reasons: ['validate_meta_invalid_title'] }] };
    await renderPanel([
      { id: 'V1', type: 'vt', versionId: '1', readers: ['public'], editable: true, metadataCheck: check, data: { title: { en: 'Lakes' } } },
    ]);
    const row = screen.getByRole('treeitem', { name: /^Lakes / });
    expect(row).toHaveAccessibleDescription(/publicly available.*incomplete metadata.*editor rights.*Display metadata/);
    fireEvent.click(row.querySelector('[data-badge="issue"]') as HTMLElement);
    const dialog = await screen.findByRole('dialog', { name: 'Metadata validation' });
    expect(within(dialog).getByRole('heading', { name: 'Title' })).toBeInTheDocument();
    expect(within(dialog).getByText('Invalid title')).toBeInTheDocument();
    expect(row).toHaveAttribute('aria-checked', 'false');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.contextMenu(row);
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Metadata validation' }));
    expect(await screen.findByRole('dialog', { name: 'Metadata validation' })).toBeInTheDocument();
  });

  it('filters an active view by its legend classes from its settings, and resets', async () => {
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
    const row = screen.getByRole('treeitem', { name: /^Lakes / });
    fireEvent.click(row);
    fireEvent.contextMenu(row);
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Settings' }));
    const panel = await screen.findByRole('dialog', { name: 'Settings' });
    expect(panel).toHaveAccessibleDescription('Lakes');
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Pond' }));
    // The card legend dims the classes left out.
    await waitFor(() => expect(row.querySelectorAll('[data-off]')).toHaveLength(1));
    expect(within(panel).getByRole('slider', { name: 'Transparency' })).toHaveAttribute('aria-valuenow', '0');
    fireEvent.click(within(panel).getByRole('button', { name: 'Reset the view' }));
    await waitFor(() => expect(row.querySelectorAll('[data-off]')).toHaveLength(0));
    expect(await axeViolations(panel)).toEqual([]);
    fireEvent.keyDown(panel, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Still on: the settings do not toggle the view.
    expect(row).toHaveAttribute('aria-checked', 'true');
    // Switched off: its settings close; off, a view offers none.
    fireEvent.contextMenu(row);
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Settings' }));
    await screen.findByRole('dialog', { name: 'Settings' });
    fireEvent.click(row);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull());
    fireEvent.contextMenu(row);
    expect(within(await screen.findByRole('menu')).queryByRole('menuitem', { name: 'Settings' })).toBeNull();
  });

  it('toggles a view by click and by keyboard, and adds its placeholder layer to the map', async () => {
    const map = fakeMap();
    await renderPanel(HAND_WRITTEN, map);
    const first = items().find((el) => el.getAttribute('aria-level') === '2') as HTMLElement;
    const id = first.dataset.viewId ?? '';
    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('active')).toHaveTextContent(id);
    await waitFor(() => expect(map.layers.has(viewLayerIds(id)[0] ?? '')).toBe(true));

    act(() => first.focus());
    fireEvent.keyDown(first, { key: ' ' });
    expect(first).toHaveAttribute('aria-checked', 'false');
    await waitFor(() => expect(map.layers.size).toBe(0));
    expect(map.sources.size).toBe(0);
  });

  it('moves focus with the arrows, Home and End, and folds groups with Left and Right', async () => {
    await renderPanel();
    const tree = screen.getByRole('tree');
    const [group] = items();
    if (!group) throw new Error('no item');
    // One tab stop: the first item.
    expect(items().filter((el) => el.tabIndex === 0)).toEqual([group]);
    group.focus();
    fireEvent.keyDown(tree, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveAttribute('aria-level', '2');
    expect(items().filter((el) => el.tabIndex === 0)).toEqual([document.activeElement]);
    fireEvent.keyDown(tree, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(group);
    fireEvent.keyDown(tree, { key: 'ArrowLeft' });
    expect(group).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(tree, { key: 'ArrowRight' });
    expect(group).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(tree, { key: 'End' });
    expect(document.activeElement).toBe(items().at(-1));
    fireEvent.keyDown(tree, { key: 'Home' });
    expect(document.activeElement).toBe(items()[0]);
  });

  it('moves from the search box into the list with ArrowDown, again after going back', async () => {
    await renderPanel();
    act(() => search().focus());
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items()[0]);
    // Same target again: no state change, no re-render; focus must still move.
    act(() => search().focus());
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items()[0]);
    // The list remembers the last row.
    fireEvent.keyDown(screen.getByRole('tree'), { key: 'ArrowDown' });
    const second = document.activeElement;
    act(() => search().focus());
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    expect(second).toBe(items()[1]);
  });

  it('opens groups with matches while searching, and restores the folded ones after', async () => {
    await renderPanel();
    fireEvent.click(header('Climate'));
    expect(header('Climate')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.change(search(), { target: { value: 'drought' } });
    expect(screen.getByText(/^Views shown: 1 of/)).toBeInTheDocument();
    expect(header('Climate')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('treeitem', { name: /^Drought in the Sahel/ })).toBeInTheDocument();
    // Folding while searching is kept for this search only.
    fireEvent.click(header('Climate'));
    expect(screen.queryByRole('treeitem', { name: /^Drought in the Sahel/ })).toBeNull();
    fireEvent.change(search(), { target: { value: 'drough' } });
    expect(header('Climate')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.change(search(), { target: { value: '' } });
    expect(header('Climate')).toHaveAttribute('aria-expanded', 'false');
    expect(header('Biodiversity')).toHaveAttribute('aria-expanded', 'true');
    // A new search starts with every matching group open again.
    fireEvent.change(search(), { target: { value: 'drought' } });
    expect(header('Climate')).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows a clipped title in full in a tooltip when its row has focus', async () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.dataset.slot === 'view-title' && this.textContent === 'Mangroves' ? 1000 : 0;
      },
    });
    try {
      await renderPanel();
      const row = screen.getByRole('treeitem', { name: /^Mangroves/ });
      act(() => row.focus());
      expect(await screen.findByRole('tooltip')).toHaveTextContent('Mangroves');
      // Not clipped: no tooltip.
      const other = screen.getByRole('treeitem', { name: /^Protected areas/ });
      act(() => other.focus());
      await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    } finally {
      delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
    }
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
    expect(screen.getByRole('treeitem', { name: /^MX-A/ })).toBeInTheDocument();
    expect(screen.getByRole('treeitem', { name: /^MX-B/ })).toBeInTheDocument();
    const lago = screen.getByRole('treeitem', { name: /^Lago/ });
    expect(lago.querySelector('[data-slot="view-title"]')).toHaveAttribute('lang', 'it');
    fireEvent.change(search(), { target: { value: 'lago' } });
    expect(screen.getByText('Views shown: 1 of 3')).toBeInTheDocument();
    // No valid extent: on in the list, nothing on the map, no crash.
    fireEvent.click(screen.getByRole('treeitem', { name: /^Lago/ }));
    expect(screen.getByRole('treeitem', { name: /^Lago/ })).toHaveAttribute('aria-checked', 'true');
    expect(map.layers.size).toBe(0);
  });

  it('has no axe violations, with a group folded and a view on', async () => {
    await renderPanel();
    fireEvent.click(items()[0] as HTMLElement);
    const view = items().find((el) => el.getAttribute('aria-level') === '2') as HTMLElement;
    fireEvent.click(view);
    expect(await axeViolations()).toEqual([]);
  });
});

describe('ViewsPanel with 1000 views', () => {
  const many = generateViews(1000);

  it('renders a bounded number of rows', async () => {
    await renderPanel(many);
    expect(items().length).toBeGreaterThan(5);
    expect(items().length).toBeLessThan(80);
    // Positions describe the whole list, not the rendered window.
    const groups = items().filter((el) => el.getAttribute('aria-level') === '1');
    expect(Number(groups[0]?.getAttribute('aria-setsize'))).toBeGreaterThan(5);
  });

  it('reaches the last view with End, keeps the focused row rendered, and toggles it', async () => {
    await renderPanel(many);
    const tree = screen.getByRole('tree');
    (items()[0] as HTMLElement).focus();
    fireEvent.keyDown(tree, { key: 'End' });
    const last = document.activeElement as HTMLElement;
    expect(last).toHaveAttribute('aria-level', '2');
    expect(items().at(-1)).toBe(last);
    expect(items().length).toBeLessThan(80);
    fireEvent.keyDown(tree, { key: 'Enter' });
    expect(last).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('active')).toHaveTextContent(last.dataset.viewId ?? 'none');

    // Scrolling back to the top keeps the focused row in the DOM.
    const scroller = tree.parentElement as HTMLElement;
    act(() => scroller.scrollTo({ top: 0 }));
    expect(items()).toContain(last);
    expect(within(tree).getAllByRole('treeitem').length).toBeLessThan(80);
    // Its header is rendered too, and owns it.
    expect(header(last.dataset.group ?? '')).toBeInTheDocument();
    expectOwned();

    // Two views on: the first and the last; each stays in its own group.
    const first = items().find((el) => el.getAttribute('aria-level') === '2') as HTMLElement;
    fireEvent.click(first);
    expect(screen.getByTestId('active')).toHaveTextContent(`${last.dataset.viewId},${first.dataset.viewId}`);
    expect(first).toHaveAttribute('aria-checked', 'true');
    expectOwned();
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
    const shown = items().filter((el) => el.getAttribute('aria-level') === '2');
    expect(shown).toHaveLength(counts.type.rt);
    for (const v of shown) expect(all.find((x) => x.id === v.dataset.viewId)?.type).toBe('rt');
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
    expect(items().filter((el) => el.getAttribute('aria-level') === '2').length).toBeGreaterThan(counts.type.rt);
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
    fireEvent.click(screen.getByRole('treeitem', { name: /^Mangroves/ }));
    expect(toggle).toBeEnabled();
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(items().filter((el) => el.getAttribute('aria-level') === '2').map((el) => el.dataset.viewId)).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent(`1 / ${HAND_WRITTEN.length}`);
    // Pressed, it stays usable once the last view is off, to switch it back.
    fireEvent.click(screen.getByRole('treeitem', { name: /^Mangroves/ }));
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
    const mangroves = screen.getByRole('treeitem', { name: /^Mangroves/ });
    const protectedAreas = screen.getByRole('treeitem', { name: /^Protected areas/ });
    fireEvent.click(mangroves);
    fireEvent.click(protectedAreas);
    const filter = screen.getByRole('button', { name: 'Filter activated views' });
    fireEvent.click(filter);
    expect(filter).toHaveAttribute('aria-pressed', 'true');
    const first = screen.getByRole('treeitem', { name: /^Mangroves/ });
    act(() => first.focus());
    fireEvent.keyDown(first, { key: ' ' });
    await waitFor(() => expect(screen.getByRole('treeitem', { name: /^Protected areas/ })).toHaveFocus());
    fireEvent.keyDown(screen.getByRole('treeitem', { name: /^Protected areas/ }), { key: ' ' });
    await waitFor(() => expect(filter).toHaveFocus());
  });
});
