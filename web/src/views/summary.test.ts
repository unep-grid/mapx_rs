// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { decodeSummary, viewSummary } from './summary';

describe('decodeSummary', () => {
  it('keeps a numeric range, text values and a time range', () => {
    expect(
      decodeSummary({
        attribute: { kind: 'number', min: 1, max: 5 },
        time: { min: 10, max: 20, t0: true },
      }),
    ).toEqual({
      attribute: { kind: 'number', min: 1, max: 5 },
      time: { min: 10, max: 20 },
    });
    expect(
      decodeSummary({
        attribute: {
          kind: 'text',
          values: [
            { value: 'a', count: 2 },
            { value: 3, count: 1 },
          ],
          truncated: true,
        },
        time: null,
      }),
    ).toEqual({
      attribute: { kind: 'text', values: [{ value: 'a', count: 2 }], truncated: true },
      time: null,
    });
  });

  it('drops what is not usable', () => {
    expect(
      decodeSummary({ attribute: { kind: 'number', min: 5, max: 1 }, time: { min: 'x' } }),
    ).toEqual({ attribute: null, time: null });
    expect(decodeSummary(null)).toEqual({ attribute: null, time: null });
  });
});

describe('viewSummary', () => {
  it('reads the summary route of the view, null on an error', async () => {
    const ok = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ attribute: null, time: { min: 1, max: 2 } })),
      );
    expect(await viewSummary('P 1', 'V', undefined, ok)).toEqual({
      attribute: null,
      time: { min: 1, max: 2 },
    });
    expect(ok.mock.calls[0]?.[0]).toBe('/api/projects/P%201/views/V/summary');
    const missing = vi.fn().mockResolvedValue(new Response('{}', { status: 404 }));
    expect(await viewSummary('P', 'V', undefined, missing)).toBeNull();
  });
});
