// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { axeViolations } from '@/test/axe';
import { ThemeProvider } from '@/theme/ThemeProvider';

import {
  createDeletionApi,
  decodeAnalysis,
  type DeletionAnalysis,
  type DeletionApi,
} from './delete';
import { DeleteProjectDialog } from './DeleteProjectDialog';

const RAW = {
  projectId: 'OLD',
  title: { en: 'Old atlas', fr: 'Vieil atlas' },
  confirm: 'Old atlas',
  views: [{ id: 'V1' }],
  sources: [{ id: 'mx_src', title: { en: 'Rivers' } }],
  themes: [{ id: 'T1' }],
  sharedWith: [],
  usedElsewhere: [],
};

describe('deletion API', () => {
  it('decodes the analysis, blockers included', () => {
    expect(
      decodeAnalysis({
        ...RAW,
        usedElsewhere: [
          { kind: 'view', id: 'V9', projectId: 'P', sourceId: 'mx_src' },
          { kind: 'join', id: 'J', projectId: 'Q', sourceId: 'mx_src' },
        ],
      }),
    ).toEqual({
      projectId: 'OLD',
      title: { en: 'Old atlas', fr: 'Vieil atlas' },
      confirm: 'Old atlas',
      sharedWith: [],
      views: ['V1'],
      sources: [{ id: 'mx_src', title: { en: 'Rivers' } }],
      themes: ['T1'],
      usedElsewhere: [
        { id: 'V9', kind: 'view', projectId: 'P', sourceId: 'mx_src' },
        { id: 'J', kind: 'join', projectId: 'Q', sourceId: 'mx_src' },
      ],
    });
  });

  it('sends the typed name and reads the refusal', async () => {
    const fetchFn = vi.fn(async () =>
      Response.json({ error: 'confirm_mismatch' }, { status: 422 }),
    );
    await expect(createDeletionApi(fetchFn).remove('OLD', 'Old')).resolves.toEqual({
      ok: false,
      error: 'confirm_mismatch',
    });
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/projects/OLD',
      expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ confirm: 'Old' }) }),
    );
  });
});

function fakeApi(analysis: DeletionAnalysis): DeletionApi {
  return {
    analyse: vi.fn(async () => ({ ok: true as const, value: analysis })),
    remove: vi.fn(async () => ({ ok: true as const, value: null })),
  };
}

async function open(api: DeletionApi, onDeleted = vi.fn()) {
  render(
    <ThemeProvider>
      <DeleteProjectDialog projectId="OLD" onClose={() => {}} onDeleted={onDeleted} api={api} />
    </ThemeProvider>,
  );
  const dialog = await screen.findByRole('dialog', { name: 'Project deletion' });
  return { dialog, onDeleted };
}

describe('DeleteProjectDialog', () => {
  it('lists what goes and deletes once the English name is typed', async () => {
    const api = fakeApi(decodeAnalysis(RAW) as DeletionAnalysis);
    const { dialog, onDeleted } = await open(api);
    expect(await within(dialog).findByText('Views to delete (1)')).toBeInTheDocument();
    expect(within(dialog).getByText('Sources to delete (1)')).toBeInTheDocument();
    const remove = within(dialog).getByRole('button', { name: 'Delete project' });
    expect(remove).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Write the project name you want to delete/), {
      target: { value: 'Old atlas' },
    });
    expect(remove).toBeEnabled();
    expect(await axeViolations(dialog)).toEqual([]);
    await act(async () => fireEvent.click(remove));
    expect(api.remove).toHaveBeenCalledWith('OLD', 'Old atlas');
    expect(onDeleted).toHaveBeenCalledWith('Old atlas');
  });

  it('shows what other projects use and offers no deletion', async () => {
    const analysis = decodeAnalysis({
      ...RAW,
      usedElsewhere: [{ kind: 'view', id: 'V9', projectId: 'OTHER', sourceId: 'mx_src' }],
    }) as DeletionAnalysis;
    const { dialog } = await open(fakeApi(analysis));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'View V9 in project OTHER uses mx_src',
    );
    expect(
      within(dialog).queryByRole('button', { name: 'Delete project' }),
    ).not.toBeInTheDocument();
  });
});
