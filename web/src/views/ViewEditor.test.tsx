// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import type { SourceSearch } from '@/sources/search';
import { axeViolations } from '@/test/axe';

import { searchLayers } from '../zartigl/catalog';
import { decodeForm, type SaveResult, type ViewEditApi } from './edit';
import { createOpenWindows, metaKey, ViewsContext, type ViewsState } from './store';
import { ViewEditor, ViewEditorWindows } from './ViewEditor';

const FORM = {
  view: {
    id: 'V',
    versionId: '12',
    type: 'vt',
    projectId: 'P',
    readers: ['self', 'public'],
    editorGroups: ['self'],
    data: { title: { en: 'Lakes' }, abstract: { en: 'About' }, projects: ['Q'] },
  },
  editors: [{ id: '9', email: 'bob@mapx.test' }],
  projects: [{ id: 'Q', title: { en: 'Quiet' } }],
  pickSources: true,
};

function fakeApi(save: (body: Record<string, unknown>) => Promise<SaveResult>): ViewEditApi {
  return {
    load: vi.fn(async () => decodeForm(FORM)),
    save: vi.fn(async (_p, _v, body) => save(body)),
    searchProjects: vi.fn(async () => [{ id: 'R', title: { en: 'Rivers' } }]),
    members: vi.fn(async () => ({
      items: [{ id: '7', email: 'ann@mapx.test', role: 'member' as const }],
      total: 1,
      next: null,
      facets: { roles: { member: 1 } },
    })),
    // Masks (a geometry asked) are others than layers.
    sources: vi.fn<SourceSearch>(async (scope) => {
      const items = [
        { id: 'mx_rivers', title: { en: 'Rivers' }, type: 'vector' as const },
        { id: 'mx_zones', title: { en: 'Zones' }, type: 'vector' as const },
      ].filter((s) => (s.id === 'mx_zones') === Boolean(scope.geometry) || !scope.geometry);
      return { items, total: items.length, next: null };
    }),
    sourceInfo: vi.fn(async (_p: string, _v: string, id: string) =>
      id === 'mx_rivers'
        ? {
            geometry: {
              kind: 'line' as const,
              count: 2,
              kinds: [{ kind: 'line' as const, count: 2 }],
            },
            attributes: [{ name: 'name', type: 'string' as const }],
          }
        : {
            geometry: {
              kind: 'polygon' as const,
              count: 1234,
              kinds: [
                { kind: 'polygon' as const, count: 1234 },
                { kind: 'point' as const, count: 5 },
              ],
            },
            attributes: [
              { name: 'depth', type: 'number' as const },
              { name: 'name', type: 'string' as const },
            ],
          },
    ),
  };
}

function setup(save: (body: Record<string, unknown>) => Promise<SaveResult>) {
  const api = fakeApi(save);
  const onClose = vi.fn();
  const reload = vi.fn();
  const views = { views: [], reload, editors: createOpenWindows() } as unknown as ViewsState;
  render(
    <ViewsContext value={views}>
      <ViewEditor project="P" viewId="V" title="Lakes" onClose={onClose} api={api} />
    </ViewsContext>,
  );
  return { api, onClose, reload };
}

const win = () => screen.getByRole('dialog', { name: /Edit view : Lakes/ });
const chips = (label: string) =>
  within(screen.getByRole('list', { name: `${label}: chosen` }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

describe('ViewEditor', () => {
  it('opens a window on the stored view, choices as chips', async () => {
    setup(async () => ({ ok: true, versionId: '13' }));
    expect(within(win()).getByText('Reading the view…')).toBeInTheDocument();
    expect(await screen.findByLabelText('View title (English)')).toHaveValue('Lakes');
    expect(screen.getByLabelText('View abstract (English)')).toHaveValue('About');
    expect(chips('Other projects where the view is visible')).toEqual(['Quiet']);
    expect(chips('Read access groups')).toEqual(['Author', 'Public']);
    expect(chips('Edit access groups')).toEqual(['Author']);
    expect(
      within(screen.getByRole('group', { name: 'Members with edit access' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['bob@mapx.test']);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('searches projects and members, saves, and stays open on the new version', async () => {
    const save = vi.fn(async () => ({ ok: true as const, versionId: '13' }));
    const { api, reload } = setup(save);
    fireEvent.change(await screen.findByLabelText('View title (English)'), {
      target: { value: 'Big lakes' },
    });
    // A project found on the server.
    const projects = screen.getByRole('combobox', {
      name: 'Other projects where the view is visible',
    });
    fireEvent.change(projects, { target: { value: 'riv' } });
    fireEvent.click(await screen.findByRole('option', { name: /Rivers/ }));
    expect(api.searchProjects).toHaveBeenCalledWith('P', 'V', 'riv', expect.any(AbortSignal));
    // A member found on the server, in the window of the members field.
    const editors = screen.getByRole('group', { name: 'Members with edit access' });
    fireEvent.click(within(editors).getByRole('button', { name: 'Choose…' }));
    const members = screen.getByRole('dialog', { name: 'Select members' });
    fireEvent.change(within(members).getByRole('combobox'), { target: { value: 'ann' } });
    fireEvent.click(await within(members).findByRole('option', { name: /ann@mapx.test/ }));
    expect(api.members).toHaveBeenLastCalledWith(
      'P',
      'V',
      expect.objectContaining({ text: 'ann' }),
      expect.any(AbortSignal),
    );
    fireEvent.click(within(members).getByRole('button', { name: 'Select (2)' }));
    // A group removed by its chip.
    fireEvent.click(screen.getByRole('button', { name: 'Remove Public' }));
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith({
      versionId: '12',
      title: { en: 'Big lakes' },
      abstract: { en: 'About' },
      projects: ['Q', 'R'],
      readers: ['self'],
      editorGroups: ['self'],
      editors: ['9', '7'],
    });
    // Saved: the list reads it again; the window stays, on the view read again.
    expect(await within(win()).findByText(/^Saved at /)).toBeInTheDocument();
    expect(reload).toHaveBeenCalled();
    await waitFor(() => expect(api.load).toHaveBeenCalledTimes(2));
    expect(win()).toBeInTheDocument();
  });

  it('refuses a draft without an English title, before asking the API', async () => {
    const save = vi.fn(async () => ({ ok: true as const, versionId: '13' }));
    setup(save);
    const field = await screen.findByLabelText('View title (English)');
    fireEvent.change(field, { target: { value: ' ' } });
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('There are some issues');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('An English title is required.')).toBeInTheDocument();
    await waitFor(() => expect(field).toHaveFocus());
    expect(save).not.toHaveBeenCalled();
  });

  it('says a view saved meanwhile and reads it again', async () => {
    const { api } = setup(async () => ({ ok: false, error: 'stale' }));
    fireEvent.change(await screen.findByLabelText('View title (English)'), {
      target: { value: 'Lakes, later' },
    });
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone saved this view');
    fireEvent.click(screen.getByRole('button', { name: 'Reload the view' }));
    await waitFor(() => expect(api.load).toHaveBeenCalledTimes(2));
    expect(await screen.findByLabelText('View title (English)')).toHaveValue('Lakes');
  });

  it('closes on Close', async () => {
    const { api, onClose } = setup(async () => ({ ok: true, versionId: '13' }));
    await screen.findByLabelText('View title (English)');
    // The footer's Close (the title bar has its own).
    const close = within(win()).getAllByRole('button', { name: 'Close' }).at(-1);
    if (close) fireEvent.click(close);
    expect(onClose).toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
  });
});

describe('ViewEditorWindows', () => {
  it('opens one window per view, several at once; the same view again focuses its window', async () => {
    const editors = createOpenWindows();
    const views = {
      views: [
        { id: 'A', title: { en: 'Alpha' } },
        { id: 'B', title: { en: 'Beta' } },
      ],
      reload: vi.fn(),
      editors,
    } as unknown as ViewsState;
    const api = fakeApi(async () => ({ ok: true, versionId: '13' }));
    render(
      <ViewsContext value={views}>
        <ViewEditorWindows api={api} />
      </ViewsContext>,
    );
    act(() => editors.open(metaKey('P', 'A')));
    act(() => editors.open(metaKey('P', 'B')));
    const alpha = screen.getByRole('dialog', { name: /Edit view : Alpha/ });
    const beta = screen.getByRole('dialog', { name: /Edit view : Beta/ });
    expect(Number(beta.style.zIndex)).toBeGreaterThan(Number(alpha.style.zIndex));
    act(() => editors.open(metaKey('P', 'A')));
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    expect(Number(alpha.style.zIndex)).toBeGreaterThan(Number(beta.style.zIndex));
    expect(alpha).toHaveFocus();
    act(() => editors.close(metaKey('P', 'B')));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });
});

describe('ViewEditor source', () => {
  it('shows the layer, its geometry and attributes; another layer resets them; saves the choice', async () => {
    const save = vi.fn(async () => ({ ok: true as const, versionId: '13' }));
    const api = fakeApi(save);
    api.load = vi.fn(async () =>
      decodeForm({
        ...FORM,
        view: {
          ...FORM.view,
          data: {
            ...FORM.view.data,
            source: { layerInfo: { name: 'mx_lakes', maskName: null } },
            attribute: { name: 'depth', names: ['depth', 'name'] },
          },
        },
      }),
    );
    const views = {
      views: [],
      reload: vi.fn(),
      editors: createOpenWindows(),
    } as unknown as ViewsState;
    render(
      <ViewsContext value={views}>
        <ViewEditor project="P" viewId="V" title="Lakes" onClose={vi.fn()} api={api} />
      </ViewsContext>,
    );
    expect((await screen.findAllByText('Polygon (n = 1,234)')).length).toBeGreaterThan(0);
    const attribute = screen.getByLabelText('Source attribute');
    expect(attribute).toHaveValue('depth');
    expect(chips('Secondary attributes')).toEqual(['name']);
    // Another layer, found by searching: its attributes are to choose.
    const layer = screen.getByRole('group', { name: 'Source layer' });
    fireEvent.click(within(layer).getByRole('button', { name: 'Choose…' }));
    const browser = screen.getByRole('dialog', { name: 'Select source' });
    fireEvent.change(within(browser).getByRole('combobox', { name: 'Source layer' }), {
      target: { value: 'riv' },
    });
    fireEvent.click(await within(browser).findByRole('option', { name: /Rivers/ }));
    fireEvent.click(within(browser).getByRole('button', { name: 'Select' }));
    expect(within(layer).getByRole('listitem')).toHaveTextContent('Rivers');
    expect(api.sources).toHaveBeenLastCalledWith(
      { project: 'P', accept: ['vector'], lang: 'en' },
      expect.objectContaining({ text: 'riv' }),
      expect.anything(),
    );
    expect(await screen.findByText('Line (n = 2)')).toBeInTheDocument();
    expect(attribute).toHaveValue('');
    // Saving without an attribute is refused here.
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Choose the source attribute.')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    fireEvent.focus(attribute);
    fireEvent.click(screen.getByRole('option', { name: /name/ }));
    // A mask, then save.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Add a mask' }));
    const mask = screen.getByRole('group', { name: 'Source layer mask' });
    fireEvent.click(within(mask).getByRole('button', { name: 'Choose…' }));
    const masks = screen.getByRole('dialog', { name: 'Select source' });
    fireEvent.doubleClick(await within(masks).findByRole('option', { name: /Zones/ }));
    expect(within(mask).getByRole('listitem')).toHaveTextContent('Zones');
    // Polygons (or a kind not declared), the layer itself left out.
    expect(api.sources).toHaveBeenLastCalledWith(
      {
        project: 'P',
        accept: ['vector'],
        geometry: ['polygon', 'unknown'],
        exclude: ['mx_rivers'],
        lang: 'en',
      },
      expect.anything(),
      expect.anything(),
    );
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        source: {
          layer: 'mx_rivers',
          attribute: 'name',
          attributes: [],
          mask: 'mx_zones',
          geometry: null,
        },
      }),
    );
  });

  it('drops the mask taken as the layer: a layer is never its own mask', async () => {
    const api = fakeApi(async () => ({ ok: true as const, versionId: '13' }));
    api.load = vi.fn(async () =>
      decodeForm({
        ...FORM,
        view: {
          ...FORM.view,
          data: {
            ...FORM.view.data,
            source: { layerInfo: { name: 'mx_lakes', maskName: 'mx_zones' } },
            attribute: { name: 'depth', names: [] },
          },
        },
      }),
    );
    const views = {
      views: [],
      reload: vi.fn(),
      editors: createOpenWindows(),
    } as unknown as ViewsState;
    render(
      <ViewsContext value={views}>
        <ViewEditor project="P" viewId="V" title="Lakes" onClose={vi.fn()} api={api} />
      </ViewsContext>,
    );
    const layer = await screen.findByRole('group', { name: 'Source layer' });
    const mask = screen.getByRole('group', { name: 'Source layer mask' });
    expect(within(mask).getByRole('listitem')).toHaveTextContent('mx_zones');
    fireEvent.click(within(layer).getByRole('button', { name: 'Choose…' }));
    fireEvent.doubleClick(
      await within(screen.getByRole('dialog', { name: 'Select source' })).findByRole('option', {
        name: /Zones/,
      }),
    );
    expect(within(layer).getByRole('listitem')).toHaveTextContent('Zones');
    expect(within(mask).queryByRole('listitem')).toBeNull();
  });

  it('has no source section for other view types', async () => {
    const api = fakeApi(async () => ({ ok: true, versionId: '13' }));
    api.load = vi.fn(async () => decodeForm({ ...FORM, view: { ...FORM.view, type: 'rt' } }));
    const views = {
      views: [],
      reload: vi.fn(),
      editors: createOpenWindows(),
    } as unknown as ViewsState;
    render(
      <ViewsContext value={views}>
        <ViewEditor project="P" viewId="V" title="Lakes" onClose={vi.fn()} api={api} />
      </ViewsContext>,
    );
    await screen.findByLabelText('View title (English)');
    expect(screen.queryByRole('group', { name: 'Source layer' })).toBeNull();
  });
});

describe('ViewEditor raster', () => {
  it('edits the tiles, tests them as images, and saves only what changed', async () => {
    const save = vi.fn<(body: Record<string, unknown>) => Promise<SaveResult>>(async () => ({
      ok: true,
      versionId: '13',
    }));
    const api = fakeApi(save);
    api.load = vi.fn(async () =>
      decodeForm({
        ...FORM,
        view: {
          ...FORM.view,
          type: 'rt',
          data: {
            ...FORM.view.data,
            source: { tiles: ['https://x.org/{z}/{x}/{y}.png'], tileSize: 512 },
          },
        },
      }),
    );
    const views = {
      views: [],
      reload: vi.fn(),
      editors: createOpenWindows(),
    } as unknown as ViewsState;
    render(
      <ViewsContext value={views}>
        <ViewEditor project="P" viewId="V" title="Lakes" onClose={vi.fn()} api={api} />
      </ViewsContext>,
    );
    const tiles = await screen.findByLabelText('URL of tiles endpoint');
    expect(tiles).toHaveValue('https://x.org/{z}/{x}/{y}.png');
    // Nothing changed: nothing sent, said.
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Nothing changed: nothing to save.')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    // A rename alone sends no raster part.
    fireEvent.change(screen.getByLabelText('View title (English)'), {
      target: { value: 'Renamed' },
    });
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0]).not.toHaveProperty('raster');
    await screen.findByLabelText('URL of tiles endpoint');
    // A bad address is said; a good one is tested as an image.
    const field = screen.getByLabelText('URL of tiles endpoint');
    fireEvent.change(field, { target: { value: 'ftp://x' } });
    expect(screen.getByRole('button', { name: 'Test' })).toBeDisabled();
    fireEvent.change(field, { target: { value: 'https://y.org/{z}/{x}/{y}.png' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    const tile = screen.getByRole('img', { name: 'Sample tile (zoom 0)' });
    expect(tile).toHaveAttribute('src', 'https://y.org/0/0/0.png');
    expect(tile).toHaveAttribute('referrerpolicy', 'no-referrer');
    fireEvent.load(tile);
    expect(screen.getByText(/Sample tile \(zoom 0\): Loaded/)).toBeInTheDocument();
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]?.[0]).toMatchObject({
      raster: { tiles: 'https://y.org/{z}/{x}/{y}.png', tileSize: 512, metadataId: null },
    });
  });
});

describe('ViewEditor for a member who edits', () => {
  it('shows the source without letting it change', async () => {
    const api = fakeApi(async () => ({ ok: true, versionId: '13' }));
    api.load = vi.fn(async () =>
      decodeForm({
        ...FORM,
        pickSources: false,
        view: {
          ...FORM.view,
          data: { ...FORM.view.data, source: { layerInfo: { name: 'mx_lakes' } } },
        },
      }),
    );
    const views = {
      views: [],
      reload: vi.fn(),
      editors: createOpenWindows(),
    } as unknown as ViewsState;
    render(
      <ViewsContext value={views}>
        <ViewEditor project="P" viewId="V" title="Lakes" onClose={vi.fn()} api={api} />
      </ViewsContext>,
    );
    const layer = await screen.findByRole('group', { name: 'Source layer' });
    expect(within(layer).getByRole('button', { name: 'Choose…' })).toBeDisabled();
    expect(screen.getByLabelText('Source attribute')).toBeDisabled();
    // The other fields stay open.
    expect(screen.getByLabelText('View title (English)')).toBeEnabled();
  });

  it("names the author's group with its e-mail when the form gives it, apart from the same person as a member", async () => {
    const api = fakeApi(async () => ({ ok: true, versionId: '13' }));
    api.load = vi.fn(async () => decodeForm({ ...FORM, author: ' ann@mapx.test ' }));
    const views = {
      views: [],
      reload: vi.fn(),
      editors: createOpenWindows(),
    } as unknown as ViewsState;
    render(
      <ViewsContext value={views}>
        <ViewEditor project="P" viewId="V" title="Lakes" onClose={vi.fn()} api={api} />
      </ViewsContext>,
    );
    await screen.findByLabelText('View title (English)');
    expect(chips('Read access groups')).toEqual(['Author: ann@mapx.test', 'Public']);
    expect(chips('Edit access groups')).toEqual(['Author: ann@mapx.test']);
  });
});

describe('ViewEditor unsaved changes', () => {
  it('asks before closing with changes not saved', async () => {
    const { onClose } = setup(async () => ({ ok: true, versionId: '13' }));
    fireEvent.change(await screen.findByLabelText('View title (English)'), {
      target: { value: 'Changed' },
    });
    const close = within(win()).getAllByRole('button', { name: 'Close' }).at(-1);
    if (close) fireEvent.click(close);
    const ask = await screen.findByRole('alertdialog', { name: 'Changes are not saved.' });
    expect(onClose).not.toHaveBeenCalled();
    expect(within(ask).getByRole('button', { name: 'Keep editing' })).toHaveFocus();
    // Escape on it keeps editing; the window stays.
    fireEvent.keyDown(within(ask).getByRole('button', { name: 'Keep editing' }), { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    if (close) fireEvent.click(close);
    fireEvent.click(await screen.findByRole('button', { name: 'Close without saving' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('ViewEditor for a 4D cube view', () => {
  it('chooses a catalog layer and its source, and saves the settings whole', async () => {
    const [layer] = await searchLayers('', 1);
    if (!layer) throw new Error('empty catalog');
    const title = layer.title.en ?? layer.id;
    const save = vi.fn(async () => ({ ok: true as const, versionId: '13' }));
    const api = fakeApi(save);
    api.load = vi.fn(async () =>
      decodeForm({ ...FORM, view: { ...FORM.view, type: 'vz', data: { title: { en: 'Lakes' } } } }),
    );
    const views = {
      views: [],
      reload: vi.fn(),
      editors: createOpenWindows(),
    } as unknown as ViewsState;
    render(
      <ViewsContext value={views}>
        <ViewEditor project="P" viewId="V" title="Lakes" onClose={vi.fn()} api={api} />
      </ViewsContext>,
    );
    const pick = await screen.findByRole('combobox', { name: 'Catalog layer' });
    const escaped = title.replace(
      /[.*+?^${}()|[\]\\]/g,
      '\\    fireEvent.change(pick, { target: { value: title } });',
    );
    fireEvent.change(pick, { target: { value: title } });
    const [first] = await screen.findAllByRole('option', { name: new RegExp(escaped) });
    if (!first) throw new Error('no option');
    fireEvent.click(first);
    expect(await screen.findByRole('radio', { name: 'Automatic' })).toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: 'Play when switched on' }));
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    const same = new Set((await searchLayers(title, 500)).map((l) => l.id));
    const [[body]] = save.mock.calls as unknown as [[{ zartigl: { layer: string } }]];
    expect(same.has(body.zartigl.layer)).toBe(true);
    expect(body).toEqual({
      versionId: '12',
      zartigl: {
        layer: body.zartigl.layer,
        source: 'auto',
        geoVideo: { autoplay: true },
        style: {},
      },
    });
  });

  it('edits custom date window, initial time/depth and playback speed on a vz view', async () => {
    const [layer] = await searchLayers('', 1);
    if (!layer) throw new Error('empty catalog');
    const save = vi.fn(async () => ({ ok: true as const, versionId: '14' }));
    const api = fakeApi(save);
    api.load = vi.fn(async () =>
      decodeForm({
        ...FORM,
        view: {
          ...FORM.view,
          type: 'vz',
          data: {
            title: { en: 'Currents' },
            zartigl: {
              layer: layer.id,
              source: 'auto',
              timeRange: { start: '2025-01-01', end: '2025-06-01' },
              geoVideo: {},
              style: {},
            },
          },
        },
      }),
    );
    const views = {
      views: [],
      reload: vi.fn(),
      editors: createOpenWindows(),
    } as unknown as ViewsState;
    render(
      <ViewsContext value={views}>
        <ViewEditor project="P" viewId="V" title="Lakes" onClose={vi.fn()} api={api} />
      </ViewsContext>,
    );
    const start = await screen.findByLabelText('Start date');
    expect(start).toHaveValue('2025-01-01');
    fireEvent.change(start, { target: { value: '2025-02-01' } });
    fireEvent.change(screen.getByLabelText('Initial date'), { target: { value: '2025-03-15' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Initial depth (m)' }), {
      target: { value: '-50' },
    });
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]).toEqual([
      {
        versionId: '12',
        zartigl: {
          layer: layer.id,
          source: 'auto',
          timeRange: { start: '2025-02-01', end: '2025-06-01' },
          time: '2025-03-15',
          depth: -50,
          geoVideo: {},
          style: {},
        },
      },
    ]);
  });
});
