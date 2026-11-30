// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GeometryMockDialog } from './GeometryMockDialog';

describe('GeometryMockDialog', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads feature GeoJSON, validates JSON, and saves updated geometry', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          gid: 7,
          attributes: { gid: 7 },
          hasGeom: true,
          geomStatus: 'present',
          geom: { type: 'Point', coordinates: [6.1, 46.2] },
          bbox: [6.1, 46.2, 6.1, 46.2],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn();

    render(
      <GeometryMockDialog
        open
        projectId="P"
        sourceId="mx_pts"
        gid={7}
        geomSimpleType="point"
        onSave={onSave}
        onCancel={onCancel}
      />,
    );

    const textarea = screen.getByLabelText('GeoJSON geometry');
    await waitFor(() => {
      expect(textarea).toHaveValue(
        JSON.stringify({ type: 'Point', coordinates: [6.1, 46.2] }, null, 2),
      );
    });

    // Invalid JSON shows alert without calling onSave.
    fireEvent.change(textarea, { target: { value: '{bad json' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save geometry' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    // Sample Polygon + save calls onSave with parsed GeoJSON.
    fireEvent.click(screen.getByRole('button', { name: 'Sample Polygon' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save geometry' }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ type: 'Polygon' }));
    });
  });
});
