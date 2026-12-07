// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { CoverageThumbnail } from './coverage-thumbnail';

const box = (el: Element) => ['x', 'y', 'width', 'height'].map((a) => Number(el.getAttribute(a)));

describe('CoverageThumbnail', () => {
  it('places the cells of the grid in the world, the north on top', async () => {
    const { container } = render(
      <CoverageThumbnail
        label="Where the features of Rivers are"
        extent={[0, 0, 40, 20]}
        cols={4}
        rows={2}
        cells={[
          [3, 0, 100],
          [0, 1, 1],
        ]}
      />,
    );
    expect(screen.getByRole('img', { name: 'Where the features of Rivers are' })).toBeVisible();
    const cells = [...container.querySelectorAll('[data-slot="coverage-cell"]')];
    // North-east cell: 30..40 east, 20..10 north (y grows to the south).
    expect(cells.map(box)).toEqual([
      [30, -20, 10, 10],
      [0, -10, 10, 10],
    ]);
    // Many features: darker; a single one stays visible.
    const [many, one] = cells.map((c) => Number(c.getAttribute('fill-opacity')));
    expect(many).toBe(1);
    expect(one).toBeCloseTo(0.37);
    expect(await axeViolations()).toEqual([]);
  });

  it('draws the extent alone without a grid, never smaller than a mark', () => {
    const { container, rerender } = render(
      <CoverageThumbnail label="Extent of Elevation" extent={[-10, -5, 10, 5]} />,
    );
    const extent = () => container.querySelector('[data-slot="coverage-extent"]') as Element;
    expect(box(extent())).toEqual([-10, -5, 20, 10]);
    // A point, at the edge of the world: still a mark, inside the frame.
    rerender(<CoverageThumbnail label="Extent of Elevation" extent={[180, 90, 180, 90]} />);
    expect(box(extent())).toEqual([177, -90, 3, 3]);
    // Out of range: kept in the frame.
    rerender(<CoverageThumbnail label="Extent of Elevation" extent={[-200, -100, 200, 100]} />);
    expect(box(extent())).toEqual([-180, -90, 360, 180]);
  });

  it('draws an extent across the antimeridian on both sides, not through Greenwich', () => {
    const { container } = render(
      <CoverageThumbnail label="Extent of Fiji" extent={[170, -20, -170, -10]} />,
    );
    const parts = [...container.querySelectorAll('[data-slot="coverage-extent"]')].map(box);
    expect(parts).toEqual([
      [170, 10, 10, 10],
      [-180, 10, 10, 10],
    ]);
  });
});
