// SPDX-License-Identifier: GPL-3.0-or-later
import { createSourcePreview, decodeSourceCoverage } from './preview';

describe('decodeSourceCoverage', () => {
  it('reads a grid and leaves out what is not a cell of it', () => {
    expect(
      decodeSourceCoverage({
        type: 'vector',
        extent: [1, 1, 40, 40],
        cols: 2,
        rows: 2,
        cells: [
          [1, 0, 12],
          [0, 1, 3],
          [2, 0, 5],
          [0, 0, 0],
          [0, 0.5, 1],
          ['a', 0, 1],
          [0, 1],
        ],
        sampled: true,
      }),
    ).toEqual({
      extent: [1, 1, 40, 40],
      cols: 2,
      rows: 2,
      cells: [
        [1, 0, 12],
        [0, 1, 3],
      ],
      sampled: true,
    });
  });

  it('has nothing to draw without a sound extent', () => {
    const nothing = { extent: null, cols: 1, rows: 1, cells: [], sampled: false };
    expect(decodeSourceCoverage(null)).toEqual(nothing);
    expect(decodeSourceCoverage({ extent: [1, 2, 3], cells: [[0, 0, 4]] })).toEqual(nothing);
    expect(decodeSourceCoverage({ extent: [1, 2, 3, 'north'], cols: 0, rows: -2 })).toEqual(
      nothing,
    );
  });
});

describe('createSourcePreview', () => {
  it('asks the route of the source and refuses a failure', async () => {
    const fetchFn = vi.fn(async () => Response.json({ extent: [0, 0, 1, 1], cells: [] }));
    const preview = createSourcePreview(fetchFn as unknown as typeof fetch);
    const signal = new AbortController().signal;
    expect((await preview('P/1', 'mx_a', signal)).extent).toEqual([0, 0, 1, 1]);
    expect(fetchFn).toHaveBeenCalledWith('/api/projects/P%2F1/sources/mx_a/preview', {
      credentials: 'same-origin',
      signal,
    });
    fetchFn.mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(preview('P', 'mx_a', signal)).rejects.toThrow('source preview: 404');
  });
});
