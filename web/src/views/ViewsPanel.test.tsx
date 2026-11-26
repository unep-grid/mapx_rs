// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';

import { MapContext, type MaplibreMap } from '@/map/context';
import { axeViolations } from '@/test/axe';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { generateViews, HAND_WRITTEN } from './fixture';
import { viewLayerIds } from './map-layers';
import { useViews } from './store';
import type { View } from './types';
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
    once: () => {},
    off: () => {},
  };
}

async function renderPanel(views: View[] = HAND_WRITTEN, map: ReturnType<typeof fakeMap> | null = null) {
  const result = render(
    <ThemeProvider>
      <MapContext value={map as unknown as MaplibreMap | null}>
        <ViewsProvider load={() => Promise.resolve(views)}>
          <ViewsPanel />
          <ActiveIds />
        </ViewsProvider>
      </MapContext>
    </ThemeProvider>,
  );
  await screen.findByRole('tree');
  return result;
}

const items = () => screen.getAllByRole('treeitem');
const search = () => screen.getByRole('searchbox', { name: 'Search views by title' });

describe('ViewsPanel', () => {
  it('lists the views grouped by category, with counts', async () => {
    await renderPanel();
    const groups = items().filter((el) => el.getAttribute('aria-level') === '1');
    expect(groups.length).toBeGreaterThanOrEqual(4);
    for (const g of groups) expect(g).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(`Views shown: ${HAND_WRITTEN.length} of ${HAND_WRITTEN.length}`)).toHaveAttribute('aria-live', 'polite');
    const view = items().find((el) => el.getAttribute('aria-level') === '2');
    expect(view).toHaveAttribute('aria-checked', 'false');
    expect(view).toHaveAttribute('aria-setsize');
    expect(view).toHaveAttribute('aria-posinset', '1');
  });

  it('shows a loading state, then the list', async () => {
    let resolve: (v: View[]) => void = () => {};
    render(
      <ThemeProvider>
        <ViewsProvider load={() => new Promise((r) => (resolve = r))}>
          <ViewsPanel />
        </ViewsProvider>
      </ThemeProvider>,
    );
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    await act(async () => resolve(HAND_WRITTEN));
    expect(screen.getByRole('tree')).toBeInTheDocument();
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

  it('moves from the search box into the list with ArrowDown', async () => {
    await renderPanel();
    search().focus();
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items()[0]);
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
