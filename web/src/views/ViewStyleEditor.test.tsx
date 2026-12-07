// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { VectorSpec } from '@/map/vector-style';
import { axeViolations } from '@/test/axe';

import type { Classes, ClassesQuery } from './classes';
import { decodeForm, type SaveResult, type ViewEditApi } from './edit';
import {
  createActiveViews,
  createOpenWindows,
  createStylePreviews,
  ViewsContext,
  type ViewsState,
} from './store';
import { StyleWindow } from './ViewStyleEditor';

const VT_FORM = {
  view: {
    id: 'V1',
    type: 'vt',
    versionId: '12',
    projectId: 'P',
    readers: ['public'],
    editorGroups: ['publishers'],
    data: {
      title: { en: 'Lakes' },
      source: { layerInfo: { name: 'mx_lakes' } },
      attribute: { name: 'area', type: 'number', names: ['area', 'name'] },
      geometry: { type: 'polygon' },
      style: {
        rules: [
          { value: 0, value_to: 50, color: '#2b83ba', opacity: 0.7, label_en: 'Small' },
          { value: 50, value_to: 100, color: '#d7191c', opacity: 0.7, label_en: 'Large' },
        ],
        nulls: [{ value: '', color: '#a9a9a9', opacity: 0.5, label_en: 'No data' }],
        hideNulls: false,
      },
    },
  },
  editors: [],
  projects: [],
  sources: [{ id: 'mx_lakes', title: { en: 'Lakes source' } }],
  pickSources: true,
  writeCode: false,
};

const NUMBER_CLASSES: Classes = {
  kind: 'number',
  attribute: 'area',
  count: 120,
  min: 0,
  max: 90,
  classes: [
    { kind: 'range', from: 0, to: 30, count: 70 },
    { kind: 'range', from: 30, to: 60, count: 40 },
    { kind: 'range', from: 60, to: 90, count: 10 },
  ],
};

function setup(
  save: (body: Record<string, unknown>) => Promise<SaveResult>,
  onClose = vi.fn(),
  form: unknown = VT_FORM,
) {
  const api = {
    load: vi.fn(async () => decodeForm(form)),
    save: vi.fn(async (_p: string, _v: string, b: Record<string, unknown>) => save(b)),
    sources: vi.fn(async () => ({ items: [], total: 0, next: null })),
    sourceInfo: vi.fn(async () => ({
      geometry: null,
      attributes: [
        { name: 'area', type: 'number' as const },
        { name: 'kind', type: 'string' as const },
      ],
    })),
  } as unknown as ViewEditApi;
  const active = createActiveViews();
  const stylePreviews = createStylePreviews();
  const reload = vi.fn();
  const views = {
    views: [],
    active,
    reload,
    styleEditors: createOpenWindows(),
    stylePreviews,
  } as unknown as ViewsState;
  const loadClasses = vi.fn(
    async (_p: string, _v: string, q: ClassesQuery): Promise<Classes | null> =>
      q.attribute === 'kind'
        ? {
            kind: 'text',
            attribute: 'kind',
            truncated: false,
            classes: [
              { kind: 'value', value: 'lake', count: 3 },
              { kind: 'value', value: 'all', count: 1 },
            ],
          }
        : NUMBER_CLASSES,
  );
  const loadSprites = vi.fn(async () => []);
  const rendered = render(
    <ViewsContext value={views}>
      <StyleWindow
        project="P"
        viewId="V1"
        title="Lakes"
        onClose={onClose}
        api={api}
        loadClasses={loadClasses}
        loadSprites={loadSprites}
        previewDelay={0}
      />
    </ViewsContext>,
  );
  return { api, active, stylePreviews, reload, onClose, rendered, loadClasses };
}

const win = () => screen.getByRole('dialog', { name: /^Set the style of this view : Lakes/ });
const ok = () =>
  vi.fn<(body: Record<string, unknown>) => Promise<SaveResult>>(async () => ({
    ok: true,
    versionId: '13',
  }));

describe('StyleWindow', () => {
  it('edits a rule with a live preview and saves the style alone', async () => {
    const save = ok();
    const { active, stylePreviews, reload, rendered } = setup(save);
    const from = await within(win()).findByRole('textbox', { name: 'From, rule 1' });
    expect(from).toHaveValue('0');
    // Opening does not rebuild the map layers.
    expect(stylePreviews.getSnapshot().has('V1')).toBe(false);
    // Nothing changed: nothing to save.
    expect(within(win()).getByRole('button', { name: 'Save' })).toBeDisabled();

    // The live preview switch shows the view on the map.
    fireEvent.click(within(win()).getByRole('switch', { name: 'Live preview' }));
    expect(active.getSnapshot()).toContain('V1');

    fireEvent.change(from, { target: { value: '10' } });
    fireEvent.change(within(win()).getByRole('textbox', { name: 'Label, rule 1' }), {
      target: { value: 'Medium' },
    });
    const preview = stylePreviews.getSnapshot().get('V1') as VectorSpec | undefined;
    expect(preview?.rules[0]?.value).toBe(10);
    expect(preview?.rules[0]?.label.en).toBe('Medium');

    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const body = save.mock.calls[0]?.[0] ?? {};
    expect(body.versionId).toBe('12');
    expect(body.source).toBeUndefined();
    expect(body.style).toEqual(
      expect.objectContaining({
        rules: [
          expect.objectContaining({ value: 10, value_to: 50, label_en: 'Medium' }),
          expect.objectContaining({ value: 50, value_to: 100 }),
        ],
      }),
    );
    expect(await within(win()).findByText(/^Saved at /)).toBeInTheDocument();
    expect(reload).toHaveBeenCalledTimes(1);

    rendered.unmount();
    expect(stylePreviews.getSnapshot().has('V1')).toBe(false);
  });

  it('moves rules by the handle and deletes or duplicates from the row menu', async () => {
    const { stylePreviews } = setup(ok());
    const handle = await within(win()).findByRole('button', { name: 'Move rule 1, Small' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(
      (stylePreviews.getSnapshot().get('V1') as VectorSpec | undefined)?.rules.map(
        (r) => r.label.en,
      ),
    ).toEqual(['Large', 'Small']);
    expect(screen.getByText('rule 2, Small: position 2 of 2')).toBeInTheDocument();
    // The handle follows its row on the next frame: then open a menu.
    await waitFor(() =>
      expect(within(win()).getByRole('button', { name: 'Move rule 2, Small' })).toHaveFocus(),
    );

    fireEvent.pointerDown(within(win()).getByRole('button', { name: 'Actions of rule 1, Large' }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Duplicate' }));
    expect((stylePreviews.getSnapshot().get('V1') as VectorSpec | undefined)?.rules).toHaveLength(
      3,
    );

    fireEvent.pointerDown(within(win()).getByRole('button', { name: 'Actions of rule 3, Small' }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(
      (stylePreviews.getSnapshot().get('V1') as VectorSpec | undefined)?.rules.map(
        (r) => r.label.en,
      ),
    ).toEqual(['Large', 'Large']);

    // The missing-value row: its labels in every language from its own menu.
    fireEvent.pointerDown(
      within(win()).getByRole('button', { name: 'Actions of Missing values' }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Labels in all languages' }));
    // The row field, then the popover's English field.
    await waitFor(() => expect(screen.getAllByDisplayValue('No data')).toHaveLength(2));
  });

  it('makes rules with Auto style from the classes of the API', async () => {
    const { stylePreviews, loadClasses } = setup(ok());
    await within(win()).findByRole('textbox', { name: 'From, rule 1' });
    fireEvent.click(within(win()).getByRole('button', { name: 'Auto style…' }));
    const auto = await screen.findByRole('dialog', { name: /^Auto style : Lakes/ });
    expect(await within(auto).findByText('3 classes, 120 features')).toBeInTheDocument();
    fireEvent.click(within(auto).getByRole('radio', { name: 'Quantile' }));
    await waitFor(() =>
      expect(loadClasses).toHaveBeenLastCalledWith(
        'P',
        'V1',
        { attribute: 'area', method: 'quantile', bins: 5 },
        expect.anything(),
      ),
    );
    await within(auto).findByText('3 classes, 120 features');
    fireEvent.click(within(auto).getByRole('button', { name: 'Update rules' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /^Auto style/ })).not.toBeInTheDocument(),
    );
    const rules = (stylePreviews.getSnapshot().get('V1') as VectorSpec | undefined)?.rules ?? [];
    expect(rules.map((r) => [r.value, r.valueTo])).toEqual([
      [0, 30],
      [30, 60],
      [60, 90],
    ]);
  });

  it('restyles by another attribute, saved with the source', async () => {
    const save = ok();
    const { api } = setup(save);
    fireEvent.click(await within(win()).findByRole('combobox', { name: 'Styled by' }));
    fireEvent.click(await screen.findByRole('option', { name: /^kind/ }));
    expect(await within(win()).findByText(/These rules were made for “area”/)).toBeInTheDocument();
    // Categories: one value field per rule, no upper bound.
    expect(within(win()).queryByRole('textbox', { name: 'To, rule 1' })).not.toBeInTheDocument();
    fireEvent.change(within(win()).getByRole('combobox', { name: 'Value, rule 1' }), {
      target: { value: 'lake' },
    });
    fireEvent.change(within(win()).getByRole('combobox', { name: 'Value, rule 2' }), {
      target: { value: 'pond' },
    });
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const body = save.mock.calls[0]?.[0] ?? {};
    expect(body.source).toEqual(expect.objectContaining({ layer: 'mx_lakes', attribute: 'kind' }));
    // The former attribute stays a column of the tiles.
    expect((body.source as { attributes: string[] }).attributes).toEqual(['name', 'area']);
    expect((body.style as { rules: { value: unknown }[] }).rules.map((r) => r.value)).toEqual([
      'lake',
      'pond',
    ]);
    // The view is read again (another attribute: other tiles).
    await waitFor(() => expect(api.load).toHaveBeenCalledTimes(2));
  });

  it('styles a PMTiles view by a field of a layer of its archive', async () => {
    const save = ok();
    const vp = {
      ...VT_FORM,
      view: {
        ...VT_FORM.view,
        type: 'vp',
        data: {
          title: { en: 'Lakes' },
          source: { type: 'pmtiles', id: 'mx_s', layer: 'lakes', tileType: 'mvt' },
          geometry: { type: 'point' },
          style: { rules: [] },
        },
      },
      sources: [],
      pickSources: false,
      layers: [
        { id: 'lakes', geometry: 'point', fields: { depth: 'Number', name: 'String' } },
        { id: 'rivers', geometry: 'line', fields: { flow: 'Number' } },
      ],
    };
    const { api, loadClasses } = setup(save, vi.fn(), vp);
    fireEvent.click(await within(win()).findByRole('combobox', { name: 'Layer of the archive' }));
    fireEvent.click(await screen.findByRole('option', { name: 'rivers' }));
    fireEvent.click(within(win()).getByRole('combobox', { name: 'Styled by' }));
    fireEvent.click(await screen.findByRole('option', { name: /^flow/ }));
    // Auto style counts the values of a table: not for an archive.
    expect(within(win()).getByRole('button', { name: /Auto style/ })).toBeDisabled();
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const body = save.mock.calls[0]?.[0] ?? {};
    expect(body.hosted).toEqual({ layer: 'rivers', attribute: 'flow' });
    expect(body.source).toBeUndefined();
    expect(api.sourceInfo).not.toHaveBeenCalled();
    expect(loadClasses).not.toHaveBeenCalled();
    await waitFor(() => expect(api.load).toHaveBeenCalledTimes(2));
  });

  it('asks before closing with unsaved changes and reports stale saves', async () => {
    const save = vi.fn(async (): Promise<SaveResult> => ({ ok: false, error: 'stale' }));
    const onClose = vi.fn();
    setup(save, onClose);
    const from = await within(win()).findByRole('textbox', { name: 'From, rule 1' });
    fireEvent.change(from, { target: { value: '5' } });

    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    expect(await within(win()).findByText(/Someone saved this view/i)).toBeInTheDocument();
    expect(within(win()).getByRole('button', { name: 'Reload the view' })).toBeInTheDocument();

    fireEvent.click(within(win()).getAllByRole('button', { name: 'Close' }).at(-1) as HTMLElement);
    expect(
      await screen.findByRole('alertdialog', { name: 'Changes are not saved.' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has no accessibility violations', async () => {
    const { rendered } = setup(vi.fn());
    await within(win()).findByRole('textbox', { name: 'From, rule 1' });
    expect(await axeViolations(rendered.container)).toEqual([]);
  });
});
