// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { createOpenWindows, metaKey, ViewsContext, type ViewsState } from './store';
import { ViewMetadataWindow } from './ViewMetadata';

describe('ViewMetadataWindow', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 404 })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('opens a window per view; the same view again comes to the front; closing one keeps the other', async () => {
    const metadata = createOpenWindows();
    const views = {
      views: [
        { id: 'A', title: { en: 'Alpha' } },
        { id: 'B', title: { en: 'Beta' } },
      ],
      metadata,
    } as unknown as ViewsState;
    render(
      <ViewsContext value={views}>
        <ViewMetadataWindow />
      </ViewsContext>,
    );
    act(() => metadata.open(metaKey('P', 'A')));
    act(() => metadata.open(metaKey('P', 'B')));
    const alpha = screen.getByRole('dialog', { name: /Alpha/ });
    const beta = screen.getByRole('dialog', { name: /Beta/ });
    const z = (el: HTMLElement) => Number(el.style.zIndex);
    expect(z(beta)).toBeGreaterThan(z(alpha));
    act(() => metadata.open(metaKey('P', 'A')));
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    expect(z(alpha)).toBeGreaterThan(z(beta));
    expect(alpha).toHaveFocus();
    // Closing Alpha (its title bar button) leaves Beta open.
    fireEvent.click(within(alpha).getAllByRole('button', { name: 'Close' })[0] as HTMLElement);
    expect(screen.queryByRole('dialog', { name: /Alpha/ })).toBeNull();
    expect(screen.getByRole('dialog', { name: /Beta/ })).toBeInTheDocument();
  });
});
