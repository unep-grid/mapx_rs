// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { decodeForm, type SaveResult, type ViewEditApi } from './edit';
import { ViewEditor } from './ViewEditor';

const FORM = {
  view: {
    id: 'V',
    versionId: '12',
    type: 'vt',
    projectId: 'P',
    readers: ['self', 'public'],
    editorGroups: ['self'],
    data: { title: { en: 'Lakes' }, abstract: { en: 'About' }, projects: [] },
  },
  editors: ['9'],
  members: [{ id: '7', email: 'ann@mapx.test' }],
  projects: [
    { id: 'P', title: { en: 'Here' } },
    { id: 'Q', title: { en: 'Quiet' } },
  ],
};

function setup(save: (body: Record<string, unknown>) => Promise<SaveResult>) {
  const api: ViewEditApi = {
    load: vi.fn(async () => decodeForm(FORM)),
    save: vi.fn(async (_p, _v, body) => save(body)),
  };
  const onClose = vi.fn();
  render(<ViewEditor project="P" viewId="V" title="Lakes" id="ed" onClose={onClose} api={api} />);
  return { api, onClose };
}

describe('ViewEditor', () => {
  it('shows the general section of the stored view', async () => {
    setup(async () => ({ ok: true, versionId: '13' }));
    expect(screen.getByRole('status')).toHaveTextContent('Reading the view');
    expect(await screen.findByLabelText('View title (English)')).toHaveValue('Lakes');
    expect(screen.getByLabelText('View abstract (English)')).toHaveValue('About');
    // Its own project is not offered; the others are.
    expect(screen.queryByRole('checkbox', { name: 'Here' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Quiet' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Public' })).toBeChecked();
    // Members by address; a granted user the caller cannot name, by id.
    expect(screen.getByRole('checkbox', { name: 'ann@mapx.test' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'User 9' })).toBeChecked();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('saves the section with the version it was read at', async () => {
    const save = vi.fn(async () => ({ ok: true as const, versionId: '13' }));
    const { onClose } = setup(save);
    fireEvent.change(await screen.findByLabelText('View title (English)'), {
      target: { value: 'Big lakes' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Quiet' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Members' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledWith(true));
    expect(save).toHaveBeenCalledWith({
      versionId: '12',
      title: { en: 'Big lakes' },
      abstract: { en: 'About' },
      projects: ['Q'],
      readers: ['self', 'public', 'members'],
      editorGroups: ['self'],
      editors: ['9'],
    });
  });

  it('refuses a draft without an English title, before asking the API', async () => {
    const save = vi.fn(async () => ({ ok: true as const, versionId: '13' }));
    setup(save);
    const field = await screen.findByLabelText('View title (English)');
    fireEvent.change(field, { target: { value: ' ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('There are some issues');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('An English title is required.')).toBeInTheDocument();
    await waitFor(() => expect(field).toHaveFocus());
    expect(save).not.toHaveBeenCalled();
  });

  it('says a view saved meanwhile and reads it again', async () => {
    const { api, onClose } = setup(async () => ({ ok: false, error: 'stale' }));
    await screen.findByLabelText('View title (English)');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone saved this view');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reload the view' }));
    await waitFor(() => expect(api.load).toHaveBeenCalledTimes(2));
    expect(await screen.findByLabelText('View title (English)')).toHaveValue('Lakes');
  });

  it('closes without saving on Cancel', async () => {
    const { api, onClose } = setup(async () => ({ ok: true, versionId: '13' }));
    await screen.findByLabelText('View title (English)');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledWith(false);
    expect(api.save).not.toHaveBeenCalled();
  });

  it('says when the view cannot be read', async () => {
    const api: ViewEditApi = { load: vi.fn(async () => null), save: vi.fn() };
    render(<ViewEditor project="P" viewId="V" title="Lakes" id="ed" onClose={vi.fn()} api={api} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be read');
  });
});
