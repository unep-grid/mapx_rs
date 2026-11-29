// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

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
};

function fakeApi(save: (body: Record<string, unknown>) => Promise<SaveResult>): ViewEditApi {
  return {
    load: vi.fn(async () => decodeForm(FORM)),
    save: vi.fn(async (_p, _v, body) => save(body)),
    searchProjects: vi.fn(async () => [{ id: 'R', title: { en: 'Rivers' } }]),
    searchMembers: vi.fn(async () => [{ id: '7', email: 'ann@mapx.test' }]),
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
    expect(chips('Read access groups')).toEqual(['Myself', 'Public']);
    expect(chips('Edit access groups')).toEqual(['Myself', 'bob@mapx.test']);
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
    // A member found on the server, in the edit access field.
    const editors = screen.getByRole('combobox', { name: 'Edit access groups' });
    fireEvent.change(editors, { target: { value: 'ann' } });
    fireEvent.click(await screen.findByRole('option', { name: 'ann@mapx.test' }));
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
    await screen.findByLabelText('View title (English)');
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
