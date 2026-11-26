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
