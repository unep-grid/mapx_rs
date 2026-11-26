// SPDX-License-Identifier: GPL-3.0-or-later
import { buttonVariants } from '@/components/ui/button';
import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { forceState } from './force-state';

describe('forceState', () => {
  it('keeps only the utilities of one state, unprefixed', () => {
    expect(forceState('bg-primary hover:bg-primary-hover active:bg-primary-active', 'hover')).toBe('bg-primary-hover');
    expect(forceState(focusRing, 'focus-visible')).toBe('outline-2 outline-offset-2 outline-ring');
    expect(forceState('bg-primary', 'active')).toBe('');
  });

  it('overrides the resting fill when merged after the component classes', () => {
    const base = buttonVariants({ variant: 'default' });
    const hovered = cn(base, forceState(base, 'hover')).split(' ');
    expect(hovered).toContain('bg-primary-hover');
    expect(hovered).not.toContain('bg-primary');
  });
});
