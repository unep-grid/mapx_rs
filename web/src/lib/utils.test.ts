// SPDX-License-Identifier: GPL-3.0-or-later
import { cn } from './utils';

describe('cn', () => {
  it('joins truthy classes', () => {
    expect(cn('a', false, 'b', undefined)).toBe('a b');
  });
  it('resolves tailwind conflicts, last wins', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4');
  });
});

describe('cn with the MapX type scale', () => {
  it('keeps a MapX text size next to a text colour', () => {
    for (const size of ['title', 'body', 'control', 'small', 'attribution', 'meta']) {
      expect(cn(`text-${size}`, 'text-foreground').split(' ')).toEqual([
        `text-${size}`,
        'text-foreground',
      ]);
    }
  });

  it('still resolves two sizes to the last one', () => {
    expect(cn('text-small', 'text-body')).toBe('text-body');
  });
});
