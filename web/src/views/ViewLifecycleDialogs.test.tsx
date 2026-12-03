// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { DeleteViewDialog, NewViewDialog } from './ViewLifecycleDialogs';

describe('NewViewDialog', () => {
  it('creates a view of a type with a title, custom code for developers only', async () => {
    const create = vi.fn(async () => ({ ok: true as const, id: 'MX-NEW' }));
    const onCreated = vi.fn();
    const { rerender } = render(
      <NewViewDialog
        project="P"
        open
        onOpenChange={vi.fn()}
        developer={false}
        onCreated={onCreated}
        create={create}
      />,
    );
    const type = screen.getByRole('combobox', { name: 'Type of the view' });
    fireEvent.click(type);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Vector',
      'External raster',
      '4D Cube',
      'Story map',
    ]);
    fireEvent.keyDown(type, { key: 'Escape' });
    expect(await axeViolations(document.body)).toEqual([]);
    // No title: said here, nothing sent.
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByText('An English title is required.')).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
    fireEvent.click(type);
    fireEvent.click(screen.getByRole('option', { name: 'External raster' }));
    fireEvent.change(screen.getByLabelText('View title'), { target: { value: ' Cover ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('MX-NEW'));
    expect(create).toHaveBeenCalledWith('P', 'rt', { en: 'Cover' });
    rerender(
      <NewViewDialog
        project="P"
        open
        onOpenChange={vi.fn()}
        developer
        onCreated={onCreated}
        create={create}
      />,
    );
    fireEvent.click(screen.getByRole('combobox', { name: 'Type of the view' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toContain('Custom code');
  });

  it('sends hosted vector and raster views to the upload, which makes them', () => {
    const onOpenChange = vi.fn();
    const onUpload = vi.fn();
    render(
      <NewViewDialog
        project="P"
        open
        onOpenChange={onOpenChange}
        developer={false}
        onCreated={vi.fn()}
        onUpload={onUpload}
      />,
    );
    expect(
      screen.getByText('Hosted vector tiles and rasters are made from a file you upload.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Upload a file' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onUpload).toHaveBeenCalled();
  });
});

describe('DeleteViewDialog', () => {
  it('deletes on confirmation, and says when it could not', async () => {
    const onDeleted = vi.fn();
    const remove = vi.fn(async () => false);
    render(
      <DeleteViewDialog
        project="P"
        view="V"
        title="Lakes"
        open
        onOpenChange={vi.fn()}
        onDeleted={onDeleted}
        remove={remove}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Delete Lakes' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Lakes could not be deleted')).toBeInTheDocument();
    expect(onDeleted).not.toHaveBeenCalled();
    remove.mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(remove).toHaveBeenCalledWith('P', 'V');
  });
});
