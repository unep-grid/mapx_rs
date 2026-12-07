// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

import { type CoverageCell, CoverageThumbnail } from './coverage-thumbnail';

/** A made-up layer over West Africa: denser along a diagonal. */
const CELLS: CoverageCell[] = Array.from({ length: 16 * 10 }, (_, i) => {
  const [col, row] = [i % 16, Math.floor(i / 16)];
  const count = Math.round(400 * Math.exp(-(((col - row * 1.6) / 3) ** 2)));
  return [col, row, count] as const;
}).filter((c) => c[2] > 2);

function Example() {
  // #region kinds
  return (
    <div className="flex flex-col gap-4">
      <Row label="Features counted on a grid">
        <div {...sid('coverage-thumbnail/grid')}>
          <CoverageThumbnail
            label="Where the features of Villages are"
            extent={[-18, 4, 16, 25]}
            cols={16}
            rows={10}
            cells={CELLS}
          />
        </div>
      </Row>
      <Row label="An extent alone (a hosted file)">
        <div {...sid('coverage-thumbnail/extent')}>
          <CoverageThumbnail label="Extent of Elevation" extent={[60, 5, 100, 38]} />
        </div>
      </Row>
      <Row label="A place too small to see: the smallest mark">
        <div {...sid('coverage-thumbnail/small')}>
          <CoverageThumbnail label="Extent of Geneva" extent={[6.1, 46.17, 6.18, 46.24]} />
        </div>
      </Row>
      <Row label="Across the antimeridian (west past east)">
        <div {...sid('coverage-thumbnail/antimeridian')}>
          <CoverageThumbnail label="Extent of Fiji" extent={[172, -22, -176, -12]} />
        </div>
      </Row>
      <Row label="Larger">
        <div {...sid('coverage-thumbnail/large')}>
          <CoverageThumbnail
            className="w-64"
            label="Where the features of Villages are"
            extent={[-18, 4, 16, 25]}
            cols={16}
            rows={10}
            cells={CELLS}
          />
        </div>
      </Row>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'coverage-thumbnail',
  name: 'Coverage thumbnail',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/coverage-thumbnail.tsx',
  purpose:
    'Where something is on Earth, in a thumbnail: its extent in a plain world frame and, with a grid, where its features are.',
  use: [
    'The preview of a source in the source picker: tell two sources apart by where they are.',
    'Any list of things with an extent (hosted files, views) that needs a locator, not a map.',
  ],
  dontUse: [
    'Showing the data itself: that is a view on the map.',
    'A distribution of values: use Histogram.',
  ],
  anatomy: [
    { part: 'World frame', role: 'Degrees, 2:1; the equator and the prime meridian as lines.' },
    {
      part: 'Cells',
      role: 'The cells of the grid that hold features, darker where they are many (square-root scale).',
    },
    {
      part: 'Extent',
      role: 'Without cells: the box alone. Never smaller than 3°, so a small place still shows.',
    },
  ],
  a11y: [
    'An image with a name that says what is located; the facts (type, rows, extent) are in the text beside it.',
    'Never the only way to tell two items apart.',
  ],
  tokens: ['primary (cells, extent)', 'border', 'muted (frame)'],
  decision: {
    choice: 'A locator drawn from counts, without basemap or tiles.',
    why: 'A thumbnail per row must cost one small answer and no map: the legacy preview drew the layer itself. Counts on a grid say where and how dense, in any theme.',
  },
  exports: ['CoverageCell', 'CoverageThumbnailProps', 'CoverageThumbnail'],
  examples: [{ id: 'kinds', title: 'A grid, an extent, a small place', render: () => <Example /> }],
});
