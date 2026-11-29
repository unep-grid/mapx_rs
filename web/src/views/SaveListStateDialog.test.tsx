// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { move } from './list-state';
import { createListStore } from './list-store';
import { SaveListStateDialog } from './SaveListStateDialog';
import { ViewsContext, type ViewsState } from './store';

function setup(save: (id: string, state: unknown) => Promise<boolean>) {
  const list = createListStore(null);
  list.load(
    'P',
    [
      { id: 'G', type: 'group', group: 'root', title: { en: 'Water' } },
      { id: 'A', type: 'item', group: 'G' },
    ],
    ['A', 'B'],
  );
  list.apply((s) => move(s, 'B', 'bottom'));
  const onOpenChange = vi.fn();
  const views = { project: 'P', list } as unknown as ViewsState;
  render(
    <ViewsContext value={views}>
      <SaveListStateDialog projectId="P" open onOpenChange={onOpenChange} save={save} />
    </ViewsContext>,
  );
  return { list, onOpenChange };
}

describe('SaveListStateDialog', () => {
  it('saves the list as shown in the project, then it is the project order', async () => {
    const save = vi.fn(async () => true);
    const { list, onOpenChange } = setup(save);
    expect(screen.getByText('Views: 2, groups: 1')).toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(save).toHaveBeenCalledWith('P', list.getSnapshot().state);
    expect(list.getSnapshot()).toMatchObject({ local: false });
    expect(list.getSnapshot().original.map((e) => e.id)).toEqual(['G', 'A', 'B']);
  });

  it('says when the server refused, and keeps the local copy', async () => {
    const { list, onOpenChange } = setup(async () => false);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Not saved: the server refused the list state.'),
    ).toHaveAttribute('role', 'status');
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(list.getSnapshot()).toMatchObject({ local: true });
  });
});
