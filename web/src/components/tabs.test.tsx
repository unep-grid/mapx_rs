// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';

function Example() {
  return (
    <Tabs defaultValue="layers">
      <TabsList aria-label="Panels">
        <TabsTrigger value="layers">Layers</TabsTrigger>
        <TabsTrigger value="tools">Tools</TabsTrigger>
        <TabsTrigger value="off" disabled>
          Off
        </TabsTrigger>
      </TabsList>
      <TabsContent value="layers">Layer list</TabsContent>
      <TabsContent value="tools">Tool list</TabsContent>
    </Tabs>
  );
}

describe('Tabs', () => {
  it('selects a tab with the arrow keys and shows its panel', async () => {
    render(<Example />);
    const layers = screen.getByRole('tab', { name: 'Layers' });
    expect(layers).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Layers' })).toHaveTextContent('Layer list');
    layers.focus();
    fireEvent.keyDown(layers, { key: 'ArrowRight' });
    const tools = screen.getByRole('tab', { name: 'Tools' });
    await waitFor(() => expect(tools).toHaveFocus());
    expect(tools).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Tools' })).toHaveTextContent('Tool list');
  });

  it('raises the selected tab on the panel, as MapX does, with a border kept in forced colours', () => {
    render(<Example />);
    const tab = screen.getByRole('tab', { name: 'Layers' });
    expect(tab).toHaveAttribute('data-slot', 'tabs-trigger');
    expect(tab.className).toContain('data-[state=active]:bg-background');
    expect(tab.className).toContain('data-[state=active]:shadow-sm');
    expect(tab.className).toContain('forced-colors:data-[state=active]:border-[CanvasText]');
    expect(tab.className).not.toContain('border-ring');
    expect(tab.className).toContain('hover:bg-surface-contrast');
    expect(screen.getByRole('tablist').className).toContain('bg-surface-faded');
  });

  it('has no axe violations', async () => {
    render(<Example />);
    expect(await axeViolations()).toEqual([]);
  });
});
