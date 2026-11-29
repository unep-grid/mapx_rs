// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { setArchived, setFeatured } from './lifecycle';

describe('project lifecycle', () => {
  it('archives and features through the API, the error code on a refusal', async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ archived: true })));
    expect(await setArchived('MX A', true, ok)).toEqual({ ok: true, value: true });
    expect(ok).toHaveBeenCalledWith(
      '/api/projects/MX%20A/archived',
      expect.objectContaining({ method: 'PUT', body: '{"archived":true}' }),
    );
    const featured = vi.fn(async () => new Response(JSON.stringify({ featuredRank: 2000 })));
    expect(await setFeatured('P', true, featured)).toEqual({ ok: true, value: 2000 });
    const refused = vi.fn(
      async () => new Response(JSON.stringify({ error: 'featured' }), { status: 409 }),
    );
    expect(await setArchived('P', true, refused)).toEqual({ ok: false, error: 'featured' });
    const down = vi.fn(async () => Promise.reject(new Error('x')));
    expect(await setFeatured('P', false, down)).toEqual({ ok: false, error: 'network' });
  });
});
