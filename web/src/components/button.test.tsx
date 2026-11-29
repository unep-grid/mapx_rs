// SPDX-License-Identifier: GPL-3.0-or-later
import { buttonVariants } from './ui/button';

const classes = (variant: Parameters<typeof buttonVariants>[0]) =>
  buttonVariants(variant).split(/\s+/);

describe('button tokens', () => {
  it('shows focus as an opaque outline, visible in forced-colors mode', () => {
    const c = classes({});
    expect(c).toEqual(
      expect.arrayContaining(['focus-visible:outline-2', 'focus-visible:outline-ring']),
    );
    expect(c).not.toContain('outline-none');
    expect(c.filter((x) => /ring/.test(x) && x.includes('/'))).toEqual([]);
  });

  it('default is the quiet bordered MapX button (board 04)', () => {
    const c = classes({});
    expect(c).toEqual(
      expect.arrayContaining([
        'border',
        'border-faded',
        'bg-background',
        'text-foreground',
        'hover:bg-accent',
      ]),
    );
    expect(c).not.toContain('bg-primary');
  });

  it.each([
    ['secondary', 'secondary'],
    ['destructive', 'destructive'],
  ] as const)('%s uses opaque hover and active tokens', (variant, role) => {
    const c = classes({ variant });
    expect(c).toEqual(
      expect.arrayContaining([`hover:bg-${role}-hover`, `active:bg-${role}-active`]),
    );
    expect(c.filter((x) => x.includes('/'))).toEqual([]);
  });

  it('link variant uses the link token', () => {
    const c = classes({ variant: 'link' });
    expect(c).toContain('text-link');
    expect(c).not.toContain('text-primary');
  });
});
