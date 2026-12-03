// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { decodeMetadata, safeUrl } from './metadata';

describe('decodeMetadata', () => {
  it('keeps the view record and the source documents', () => {
    const m = decodeMetadata({
      view: {
        id: 'V',
        type: 'vt',
        title: { en: 'Lakes' },
        projects: [{ id: 'P', title: { en: 'Project' } }, { title: 'x' }],
        readers: ['public', 3],
        author: 'author@mapx.test',
        metadataUrl: 'javascript:alert(1)',
      },
      sources: [
        {
          id: 'mx_a',
          meta: {
            text: {
              title: { en: 'A' },
              keywords: { keys: ['water', 4, ''] },
              attributes: { pop: { en: 'Population' } },
              attributes_alias: { pop: { en: 'Pop.' } },
            },
            contact: {
              contacts: [
                {
                  name: 'Data desk',
                  email: 'data@unep.org',
                  function: 'custodian',
                  city: 'Geneva',
                },
                { email: 'not an email' },
              ],
            },
            origin: {
              homepage: { url: 'https://unep.org' },
              source: { urls: [{ url: 'ftp://x' }, { url: 'https://a.org/d.zip', label: 'Data' }] },
            },
            temporal: { range: { is_timeless: true } },
          },
        },
        { meta: {} },
      ],
    });
    expect(m?.view).toMatchObject({
      id: 'V',
      projects: [{ id: 'P', title: { en: 'Project' } }],
      readers: ['public', '3'],
      author: 'author@mapx.test',
      metadataUrl: null,
    });
    expect(decodeMetadata({ view: { id: 'V', author: 7 } })?.view.author).toBeNull();
    expect(m?.sources).toHaveLength(1);
    expect(m?.sources[0]).toMatchObject({
      part: 0,
      keywords: ['water', '4'],
      attributes: [{ name: 'pop', description: { en: 'Population' }, alias: { en: 'Pop.' } }],
      contacts: [
        { name: 'Data desk', email: 'data@unep.org', role: 'custodian', address: 'Geneva' },
      ],
      homepage: { url: 'https://unep.org/', label: 'unep.org' },
      downloads: [{ url: 'https://a.org/d.zip', label: 'Data' }],
      timeless: true,
    });
  });

  it('refuses a body without a view id', () => {
    expect(decodeMetadata({ view: {} })).toBeNull();
    expect(decodeMetadata(null)).toBeNull();
  });

  it('keeps one plain mailbox only, and the part and prefix of a join', () => {
    const m = decodeMetadata({
      view: { id: 'V' },
      sources: [
        {
          id: 'mx_j',
          part: 2,
          prefix: 'j1_',
          meta: {
            contact: {
              contacts: [
                { name: 'A', email: 'a@b.org?bcc=x@y.org' },
                { name: 'B', email: 'b@c.org%0Abcc:x' },
                { name: 'C', email: 'c@d.org' },
              ],
            },
          },
        },
      ],
    });
    expect(m?.sources[0]).toMatchObject({ part: 2, prefix: 'j1_' });
    expect(m?.sources[0]?.contacts.map((c) => c.email)).toEqual([null, null, 'c@d.org']);
  });

  it('accepts http(s) links only', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,x')).toBeNull();
    expect(safeUrl('http://a.org')).toBe('http://a.org/');
  });
});
