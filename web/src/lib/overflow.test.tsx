// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from '@testing-library/react';

import { useOverflows } from './overflow';

function Box({ scroll, client }: { scroll: number; client: number }) {
  const [ref, overflows] = useOverflows<HTMLDivElement>();
  return (
    <div
      ref={(el) => {
        if (el) {
          Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scroll });
          Object.defineProperty(el, 'clientHeight', { configurable: true, value: client });
        }
        ref(el);
      }}
      data-testid="box"
      tabIndex={overflows ? 0 : undefined}
    />
  );
}

describe('useOverflows', () => {
  it('is true only when the content is taller than the box', () => {
    const { unmount } = render(<Box scroll={300} client={156} />);
    expect(screen.getByTestId('box')).toHaveAttribute('tabindex', '0');
    unmount();
    render(<Box scroll={100} client={156} />);
    expect(screen.getByTestId('box')).not.toHaveAttribute('tabindex');
  });
});
