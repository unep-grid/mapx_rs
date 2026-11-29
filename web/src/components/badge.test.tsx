// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { Badge, badgeVariants } from './ui/badge';

describe('Badge', () => {
  it('renders a span, or its child with asChild', () => {
    render(
      <>
        <Badge>Public</Badge>
        <Badge asChild variant="outline">
          <a href="#tags">Tag</a>
        </Badge>
      </>,
    );
    expect(screen.getByText('Public').tagName).toBe('SPAN');
    expect(screen.getByRole('link', { name: 'Tag' })).toHaveAttribute('data-slot', 'badge');
  });

  it.each(['default', 'secondary', 'destructive', 'outline'] as const)(
    '%s uses opaque tokens',
    (variant) => {
      expect(
        badgeVariants({ variant })
          .split(/\s+/)
          .filter((c) => c.includes('/')),
      ).toEqual([]);
    },
  );

  it('has no axe violations', async () => {
    render(
      <>
        {(['default', 'secondary', 'destructive', 'outline'] as const).map((v) => (
          <Badge key={v} variant={v}>
            {v}
          </Badge>
        ))}
      </>,
    );
    expect(await axeViolations()).toEqual([]);
  });
});
