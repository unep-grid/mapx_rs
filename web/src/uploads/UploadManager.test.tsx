// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { I18nContext, type I18n } from '@/i18n/context';
import { translate } from '@/i18n/translate';
import { axeViolations } from '@/test/axe';

import { createManager } from './manager';
import type { sendFile } from './transport';
import { UploadManager } from './UploadManager';

const i18n: I18n = {
  language: 'en',
  requestedLanguage: 'en',
  setLanguage: async () => {},
  t: (k, p) => translate(k, {}, p),
};

function setup(canPublish = true) {
  const send = vi.fn(async () => ({ id: 'u1', offset: 1, size: 1, state: 'queued' }));
  const manager = createManager(
    send as unknown as typeof sendFile,
    () => {},
    async () => null,
  );
  manager.setScope('u1', 'P');
  manager.setOpen(true);
  const view = render(
    <I18nContext value={i18n}>
      <UploadManager manager={manager} project="P" canPublish={canPublish} />
    </I18nContext>,
  );
  return { manager, send, ...view };
}

describe('UploadManager', () => {
  it('lists added files as datasets with their settings, and sends one with its options', async () => {
    const { manager, send, container } = setup();
    expect(screen.getByText(/Drop files here/)).toBeInTheDocument();
    const input = container.querySelector<HTMLInputElement>('[data-slot="upload-input"]');
    fireEvent.change(input as HTMLInputElement, {
      target: { files: [new File(['x'], 'rivers.gpkg'), new File(['x'], 'r.shp')] },
    });
    const items = screen
      .getAllByRole('listitem')
      .filter((li) => li.getAttribute('data-slot') === 'upload-item');
    expect(items).toHaveLength(2);
    const [rivers, shp] = items as [HTMLElement, HTMLElement];
    expect(within(shp).getByText('Missing part: .dbf. Drop it here.')).toBeInTheDocument();
    expect(within(shp).getByRole('button', { name: 'Send r' })).toBeDisabled();
    fireEvent.click(within(rivers).getByText('Settings'));
    expect(
      within(rivers).getByRole('checkbox', { name: 'Automatically create a view' }),
    ).toBeChecked();
    fireEvent.click(
      within(rivers).getByRole('checkbox', { name: 'Allow this source to be downloaded' }),
    );
    // File uploads without client-side attribute inspection hide the attribute picker.
    expect(within(rivers).queryByRole('textbox', { name: 'Attribute of the view' })).toBeNull();
    fireEvent.change(within(rivers).getByRole('textbox', { name: 'Source title' }), {
      target: { value: 'Rivers 2024' },
    });
    expect(await axeViolations()).toEqual([]);
    fireEvent.click(within(rivers).getByRole('button', { name: 'Send Rivers 2024' }));
    await vi.waitFor(() => expect(manager.getSnapshot().items[0]?.state).toBe('sent'));
    expect((send.mock.calls[0] as unknown[])[3]).toMatchObject({
      title: 'Rivers 2024',
      enableDownload: true,
      createView: true,
    });
    expect(
      screen.getByText('Sent: the server imports it (see the notifications)'),
    ).toBeInTheDocument();
  });

  it('offers the attributes of a local view, and no coordinate system', () => {
    const { manager } = setup();
    act(() =>
      manager.addLocal({
        id: 'MX-GJ-A',
        title: 'Lakes',
        blob: new Blob(['{"type":"FeatureCollection","features":[]}']),
        attributes: ['name', 'depth'],
      }),
    );
    fireEvent.click(screen.getByText('Settings'));
    const select = screen.getByRole('combobox', { name: 'Attribute of the view' });
    expect(select).toHaveAttribute('placeholder', 'Picked by the server');
    fireEvent.focus(select);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['name', 'depth']);
    expect(
      screen.queryByRole('checkbox', { name: 'Assign the coordinate system below' }),
    ).toBeNull();
    expect(screen.getByText('From the local view “Lakes” (WGS 84)')).toBeInTheDocument();
  });

  it('says only publishers send, and sends nothing for others', () => {
    const { manager, send } = setup(false);
    act(() => manager.addFiles([new File(['x'], 'a.gpkg')]));
    expect(
      screen.getByText('Only publishers of the open project can upload sources'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload all' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send a' })).toBeDisabled();
    expect(send).not.toHaveBeenCalled();
  });
});
