// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import type { LayersResult } from './wms';
import { WmsHelper } from './ViewEditWms';

function setup(answer: LayersResult) {
  const load = vi.fn(async () => answer);
  const onGenerate = vi.fn();
  render(<WmsHelper tileSize={256} onGenerate={onGenerate} load={load} />);
  fireEvent.click(screen.getByText('WMS configurator'));
  return { load, onGenerate };
}

describe('WmsHelper', () => {
  it('reads the layers of an https service and generates its URLs', async () => {
    const { load, onGenerate } = setup({
      ok: true,
      layers: [
        { name: 'cover', title: 'Land cover' },
        { name: 'cover:forest', title: 'Forest' },
      ],
    });
    const address = screen.getByLabelText('WMS service address (https)');
    const button = screen.getByRole('button', { name: 'Get the layers' });
    fireEvent.change(address, { target: { value: 'http://maps.example.org/wms' } });
    expect(button).toBeDisabled();
    fireEvent.change(address, { target: { value: 'https://maps.example.org/wms' } });
    fireEvent.click(button);
    expect(load).toHaveBeenCalledWith('https://maps.example.org/wms', expect.any(AbortSignal));
    expect(await screen.findByText('WMS layers loaded: 2')).toBeInTheDocument();
    const picker = screen.getByRole('combobox', { name: 'WMS layer' });
    fireEvent.change(picker, { target: { value: 'forest' } });
    fireEvent.click(screen.getByRole('option', { name: /Forest/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Generate URLs' }));
    const urls = onGenerate.mock.calls[0]?.[0] as { tiles: string; legend: string };
    expect(urls.tiles).toContain('layers=cover%3Aforest');
    expect(urls.tiles).toContain('{bbox-epsg-3857}');
    expect(urls.tiles).toContain('width=256');
    expect(urls.legend).toContain('request=GetLegendGraphic');
    expect(screen.getByText(/Tile and legend URLs set from Forest/)).toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('says why the layers could not be read', async () => {
    setup({ ok: false, error: 'not_wms' });
    fireEvent.change(screen.getByLabelText('WMS service address (https)'), {
      target: { value: 'https://maps.example.org/page' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Get the layers' }));
    expect(
      await screen.findByText('The answer is not a WMS capabilities document.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'WMS layer' })).toBeNull();
  });
});
