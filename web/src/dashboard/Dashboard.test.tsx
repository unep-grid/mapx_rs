// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';

import { TooltipProvider } from '@/components/ui/tooltip';
import { createLocalViews } from '@/local-views/store';
import { axeViolations } from '@/test/axe';
import { createViewFilters } from '@/views/filter-store';
import { createListStore } from '@/views/list-store';
import {
  createActiveViews,
  createOpenWindows,
  createStylePreviews,
  createTemporaryViews,
  ViewsContext,
} from '@/views/store';
import type { ViewItem } from '@/views/types';
import { viewType } from '@/views/view-types';
import type { ViewTypeModule } from '@/views/view-types/contract';

import { Dashboard } from './Dashboard';
import type { DashboardSpec, WidgetProps, WidgetRegistry } from './widgets';

const base = {
  versionId: '1',
  type: 'vt',
  abstract: {},
  collections: [],
  extent: null,
  isPublic: true,
  vector: null,
  raster: null,
  projectId: null,
  modifiedAt: null,
  editable: false,
  metadataCheck: null,
} as const;

const board = (kind: string, more: Partial<DashboardSpec> = {}): DashboardSpec => ({
  widgets: [{ key: 'w0', kind, width: 'md', height: 'sm', opens: kind !== 'legacy' }],
  layout: 'fit',
  closed: false,
  ...more,
});

const VIEWS: ViewItem[] = [
  { ...base, id: 'OLD', title: { en: 'Old dashboard' }, dashboard: board('legacy') },
  { ...base, id: 'LIVE', title: { en: 'Sea surface' }, dashboard: board('probe') },
  {
    ...base,
    id: 'QUIET',
    title: { en: 'Quiet' },
    dashboard: board('probe', { closed: true }),
  },
  { ...base, id: 'BROKEN', title: { en: 'Broken' }, dashboard: board('boom') },
  { ...base, id: 'ODD', title: { en: 'Odd' }, dashboard: board('nothing-like-it') },
  { ...base, id: 'NONE', title: { en: 'No dashboard' }, dashboard: null },
  {
    ...base,
    id: 'TYPED',
    type: 'rt',
    title: { en: 'Typed' },
    dashboard: board('legacy'),
  },
];

const life: string[] = [];

function Probe({ view }: WidgetProps) {
  useEffect(() => {
    life.push(`mount ${view.id}`);
    return () => void life.push(`unmount ${view.id}`);
  }, [view.id]);
  return <p>Probe of {view.id}</p>;
}

function Boom(): never {
  throw new Error('boom');
}

const REGISTRY: WidgetRegistry = { probe: Probe, boom: Boom };

function setup() {
  life.length = 0;
  const active = createActiveViews();
  render(
    <TooltipProvider>
      <ViewsContext
        value={{
          views: VIEWS,
          error: false,
          project: null,
          filters: createViewFilters(),
          table: createOpenWindows(),
          metadata: createOpenWindows(),
          list: createListStore(null),
          temporary: createTemporaryViews(),
          local: createLocalViews(null),
          active,
          reload: () => {},
          editors: createOpenWindows(),
          codeEditors: createOpenWindows(),
          styleEditors: createOpenWindows(),
          stylePreviews: createStylePreviews(),
        }}>
        <Dashboard id="dash" registry={REGISTRY} />
      </ViewsContext>
    </TooltipProvider>,
  );
  const on = (id: string, value = true) => act(() => active.set(id, value));
  return { on };
}

const handle = () => screen.queryByRole('button', { name: /^Dashboard/ });
const toggle = () => fireEvent.click(screen.getByRole('button', { name: /^Dashboard/ }));
const panel = () => screen.queryByRole('region', { name: 'Dashboard' });

describe('Dashboard runtime', () => {
  it('has no handle until a switched-on view brings widgets', () => {
    const { on } = setup();
    expect(handle()).toBeNull();
    on('NONE');
    expect(handle()).toBeNull();
  });

  it('shows a stored MapX 1 widget as a note, closed, without running it', async () => {
    const { on } = setup();
    on('OLD');
    expect(handle()).toHaveAccessibleName('Dashboard, 1');
    expect(panel()).toBeNull();
    toggle();
    expect(panel()).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Old dashboard' })).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(/previous MapX/);
    expect(await axeViolations()).toEqual([]);
  });

  it('mounts a widget with its view and unmounts it when the view goes, open or not', () => {
    const { on } = setup();
    on('LIVE');
    // Its widget asks: the dashboard opens.
    expect(panel()).not.toBeNull();
    expect(screen.getByText('Probe of LIVE')).toBeInTheDocument();
    expect(life).toEqual(['mount LIVE']);
    // Closed, the widget lives on (a time player keeps playing).
    toggle();
    expect(panel()).toBeNull();
    expect(life).toEqual(['mount LIVE']);
    on('LIVE', false);
    expect(life).toEqual(['mount LIVE', 'unmount LIVE']);
    expect(handle()).toBeNull();
  });

  it('starts closed again once the last widget went', () => {
    const { on } = setup();
    on('LIVE');
    expect(panel()).not.toBeNull();
    on('LIVE', false);
    on('QUIET');
    expect(panel()).toBeNull();
  });

  it('mounts the widgets its type declares, before its stored ones', () => {
    const rt = viewType('rt') as { -readonly [K in keyof ViewTypeModule]: ViewTypeModule[K] };
    rt.widgets = () => [{ key: 't0', kind: 'probe', width: 'sm', height: 'xs', opens: true }];
    try {
      const { on } = setup();
      on('TYPED');
      expect(panel()).not.toBeNull();
      expect(life).toEqual(['mount TYPED']);
      const cards = screen.getAllByRole('article');
      expect(cards.map((c) => c.getAttribute('data-width'))).toEqual(['sm', 'md']);
      on('TYPED', false);
      expect(life).toEqual(['mount TYPED', 'unmount TYPED']);
    } finally {
      delete rt.widgets;
    }
  });

  it('stays closed for a view whose dashboard says so', () => {
    const { on } = setup();
    on('QUIET');
    expect(handle()).not.toBeNull();
    expect(panel()).toBeNull();
    expect(life).toEqual(['mount QUIET']);
  });

  it('keeps a failing widget in its card; the others go on', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { on } = setup();
    on('LIVE');
    on('BROKEN');
    on('ODD');
    expect(screen.getByRole('alert')).toHaveTextContent(/stopped working/);
    expect(screen.getByText('Probe of LIVE')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(/not available/);
    expect(handle()).toHaveAccessibleName('Dashboard');
    vi.restoreAllMocks();
  });
});
