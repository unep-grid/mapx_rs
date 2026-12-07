// SPDX-License-Identifier: GPL-3.0-or-later
import { EditorView } from '@codemirror/view';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { decodeForm, type SaveResult, type ViewEditApi } from './edit';
import { createOpenWindows, ViewsContext, type ViewsState } from './store';
import { CodeWindow } from './ViewCodeEditor';

const FORM = (writeCode: boolean) => ({
  view: {
    id: 'C',
    versionId: '12',
    type: 'cc',
    projectId: 'P',
    readers: ['public'],
    editorGroups: ['self'],
    data: { title: { en: 'Code' }, methods: 'return {};', source: { metadataId: 'mx_meta' } },
  },
  editors: [],
  projects: [],
  sources: [{ id: 'mx_meta', title: { en: 'Meta' } }],
  writeCode,
});

function setup(writeCode: boolean, save: (b: Record<string, unknown>) => Promise<SaveResult>) {
  const api = {
    load: vi.fn(async () => decodeForm(FORM(writeCode))),
    save: vi.fn(async (_p: string, _v: string, b: Record<string, unknown>) => save(b)),
    sources: vi.fn(async () => ({ items: [], total: 0, next: null })),
  } as unknown as ViewEditApi;
  const views = {
    views: [],
    reload: vi.fn(),
    codeEditors: createOpenWindows(),
  } as unknown as ViewsState;
  render(
    <ViewsContext value={views}>
      <CodeWindow project="P" viewId="C" title="Code" onClose={vi.fn()} api={api} />
    </ViewsContext>,
  );
  return api;
}

const win = () => screen.getByRole('dialog', { name: /^Edit code : Code/ });
const editor = async () => {
  await screen.findByRole('textbox', { name: 'Your script' });
  const el = document.querySelector<HTMLElement>('.cm-editor');
  const view = el ? EditorView.findFromDOM(el) : null;
  if (!view) throw new Error('no editor');
  return view;
};

describe('CodeWindow', () => {
  it('edits and saves the code alone, with the metadata link kept', async () => {
    const save = vi.fn<(b: Record<string, unknown>) => Promise<SaveResult>>(async () => ({
      ok: true,
      versionId: '13',
    }));
    const api = setup(true, save);
    const view = await editor();
    expect(view.state.doc.toString()).toBe('return {};');
    expect(
      within(within(win()).getByRole('group', { name: 'Metadata source' })).getByRole('listitem'),
    ).toHaveTextContent('Meta');
    act(() => view.dispatch({ changes: { from: 0, insert: '// v2\n' } }));
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith({
      versionId: '12',
      code: { methods: '// v2\nreturn {};', metadataId: 'mx_meta' },
    });
    expect(await within(win()).findByText(/^Saved at /)).toBeInTheDocument();
    // The window stays on the text as typed: no read again; the next save uses the new version.
    expect(api.load).toHaveBeenCalledTimes(1);
    act(() => view.dispatch({ changes: { from: 0, insert: '// v3\n' } }));
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]?.[0]).toMatchObject({ versionId: '13' });
  });

  it('asks before closing with code not saved', async () => {
    const onClose = vi.fn();
    const api = {
      load: vi.fn(async () => decodeForm(FORM(true))),
      save: vi.fn(),
      sources: vi.fn(async () => ({ items: [], total: 0, next: null })),
    } as unknown as ViewEditApi;
    const views = {
      views: [],
      reload: vi.fn(),
      codeEditors: createOpenWindows(),
    } as unknown as ViewsState;
    render(
      <ViewsContext value={views}>
        <CodeWindow project="P" viewId="C" title="Code" onClose={onClose} api={api} />
      </ViewsContext>,
    );
    const view = await editor();
    act(() => view.dispatch({ changes: { from: 0, insert: 'x' } }));
    fireEvent.click(within(win()).getAllByRole('button', { name: 'Close' }).at(-1) as HTMLElement);
    expect(
      await screen.findByRole('alertdialog', { name: 'Changes are not saved.' }),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is read-only for who does not write code', async () => {
    setup(false, async () => ({ ok: true, versionId: '13' }));
    const view = await editor();
    expect(view.state.readOnly).toBe(true);
    expect(within(win()).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(
      screen.getByText('Only developers write custom code: shown read-only.'),
    ).toBeInTheDocument();
  });

  it('says a view saved meanwhile', async () => {
    const api = setup(true, async () => ({ ok: false, error: 'stale' }));
    await editor();
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Someone saved this view/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reload the view' }));
    await waitFor(() => expect(api.load).toHaveBeenCalledTimes(2));
  });
});
