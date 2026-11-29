// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';
import { Settings } from 'lucide-react';

import { axeViolations } from '@/test/axe';

import { IconButton } from './icon-button';
import { Panel } from './panel';

describe('Panel', () => {
  it('is a region named by its heading, with actions and a body', () => {
    render(
      <Panel
        title="Layers"
        actions={
          <IconButton aria-label="Layer settings" size="sm">
            <Settings />
          </IconButton>
        }>
        Layer list
      </Panel>,
    );
    const region = screen.getByRole('region', { name: 'Layers' });
    expect(region).toHaveTextContent('Layer list');
    expect(screen.getByRole('heading', { level: 2, name: 'Layers' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Layer settings' })).toBeInTheDocument();
  });

  it('folds and unfolds its body from the title button', () => {
    const onOpenChange = vi.fn();
    render(
      <Panel title="Legend" collapsible headingLevel={3} onOpenChange={onOpenChange}>
        Legend body
      </Panel>,
    );
    const toggle = screen.getByRole('button', { name: 'Legend' });
    expect(screen.getByRole('heading', { level: 3, name: 'Legend' })).toContainElement(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Legend body')).toBeVisible();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByText('Legend body')).toBeNull();
    expect(screen.getByRole('region', { name: 'Legend' })).toHaveAttribute('data-state', 'closed');
  });

  it('starts closed with defaultOpen false', () => {
    render(
      <Panel title="Filters" collapsible defaultOpen={false}>
        Hidden
      </Panel>,
    );
    expect(screen.getByRole('button', { name: 'Filters' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('has no axe violations', async () => {
    render(
      <>
        <Panel title="Static">Body</Panel>
        <Panel title="Open" collapsible>
          Body
        </Panel>
        <Panel title="Closed" collapsible defaultOpen={false}>
          Body
        </Panel>
      </>,
    );
    expect(await axeViolations()).toEqual([]);
  });
});
