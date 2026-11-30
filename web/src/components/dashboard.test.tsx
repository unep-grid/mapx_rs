// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { TooltipProvider } from '@/components/ui/tooltip';
import { axeViolations } from '@/test/axe';

import { DashboardPanel, WidgetCard } from './dashboard';

function Harness({ count = 2, initialOpen = true }: { count?: number; initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <TooltipProvider>
      <DashboardPanel
        id="dash-test"
        label="Dashboard"
        open={open}
        onOpenChange={setOpen}
        count={count}>
        <WidgetCard title="Mercury emissions" subtitle="Greenland (3 kg)" width="md" height="sm">
          <p className="text-small text-muted-foreground">Chart body</p>
        </WidgetCard>
        <WidgetCard title="Chlorophyll" subtitle="2026" width="md" height="sm">
          <p className="text-small text-muted-foreground">Series body</p>
        </WidgetCard>
      </DashboardPanel>
    </TooltipProvider>
  );
}

describe('DashboardPanel & WidgetCard', () => {
  it('toggles open and closed via its attached handle and shows widget count when closed', async () => {
    render(<Harness />);
    expect(screen.getByRole('region', { name: 'Dashboard' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'Mercury emissions' }),
    ).toBeInTheDocument();

    const handle = screen.getByRole('button', { name: 'Dashboard' });
    expect(handle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(handle);
    expect(screen.queryByRole('region', { name: 'Dashboard' })).toBeNull();
    expect(screen.getByRole('button', { name: /Dashboard/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(await axeViolations()).toEqual([]);
  });

  it('retracts automatically when count is 0', () => {
    render(<Harness count={0} initialOpen />);
    expect(screen.queryByRole('region', { name: 'Dashboard' })).toBeNull();
  });

  it('renders an alert when a widget has an error', async () => {
    render(
      <WidgetCard title="Broken widget" error="Module failed to load.">
        <span>Hidden body</span>
      </WidgetCard>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Module failed to load.');
    expect(screen.queryByText('Hidden body')).toBeNull();
    expect(await axeViolations()).toEqual([]);
  });
});
