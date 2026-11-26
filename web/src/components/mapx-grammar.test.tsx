// SPDX-License-Identifier: GPL-3.0-or-later
// MapX grammar components (boards 03–05): map controls, panel handle, list
// button, view item, feature popup. Behaviour, semantics and axe.
import { fireEvent, render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { FeaturePopup } from './feature-popup';
import { controlIcons, panelIcons, viewActionIcons } from './icons';
import { ListButton, ListGroup } from './list-button';
import { ControlGroup, MapControlButton } from './map-control';
import { PanelHandle } from './panel-handle';
import { RingToggle, ViewActionBar, ViewItem, ViewSection } from './view-item';

const BADGE_LABELS = {
  public: 'Public',
  shared: 'Shared',
  metadata: 'Metadata',
  issue: 'Metadata issue',
  restricted: 'Restricted',
  stats: 'Stats',
} as const;

describe('map controls', () => {
  it('are 40 px circles in a two-column group, filled when pressed', async () => {
    const onClick = vi.fn();
    const { container } = render(
      <ControlGroup label="Map controls">
        <MapControlButton label="Zoom in" icon={controlIcons.zoomIn} onClick={onClick} />
        <MapControlButton label="Toggle dark theme" icon={controlIcons.dark} pressed />
      </ControlGroup>,
    );
    expect(screen.getByRole('group', { name: 'Map controls' }).className).toContain('grid-cols-[40px_40px]');
    const zoom = screen.getByRole('button', { name: 'Zoom in' });
    expect(zoom).not.toHaveAttribute('aria-pressed');
    fireEvent.click(zoom);
    expect(onClick).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Toggle dark theme' })).toHaveAttribute('aria-pressed', 'true');
    expect(zoom.className).toContain('size-10');
    expect(zoom.className).toContain('rounded-full');
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('panel handle', () => {
  it('names and controls its panel, and shows a counter', async () => {
    const { container } = render(
      <>
        <PanelHandle label="Main panel" icon={panelIcons.handle} expanded controls="main" />
        <PanelHandle label="Notifications" icon={panelIcons.notifications} expanded={false} controls="nc" count={3} />
        <div id="main" />
        <div id="nc" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Main panel' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Notifications, 3' })).toHaveAttribute('aria-controls', 'nc');
    expect(screen.getByText('3')).toHaveAttribute('aria-hidden', 'true');
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('list button', () => {
  it('puts the label first and the icon last, in a titled group', async () => {
    const { container } = render(
      <ListGroup title="Utilities">
        <ListButton icon={panelIcons.clearCache}>Clear cached data</ListButton>
      </ListGroup>,
    );
    expect(screen.getByRole('region', { name: 'Utilities' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear cached data' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('view item', () => {
  it('draws the ring in the view type colour, thicker when on', () => {
    const { rerender } = render(<RingToggle kind="vt" on={false} />);
    const ring = document.querySelector('[data-slot="ring-toggle"]');
    expect(ring?.className).toContain('border-view-vt');
    expect(ring?.className).toContain('border-[3px]');
    rerender(<RingToggle kind="vt" on />);
    expect(document.querySelector('[data-slot="ring-toggle"]')?.className).toContain('border-[5px]');
    expect(document.querySelector('[data-slot="ring-toggle"]')?.className).toContain('border-view-vt-on');
  });

  it('shows title and named badges closed, legend and action bar open', async () => {
    const { container } = render(
      <ViewItem title="Protected areas" kind="vt" on badges={['public', 'issue']} badgeLabels={BADGE_LABELS}>
        <ViewSection label="Legend">
          <p>1 - 2</p>
        </ViewSection>
        <ViewActionBar
          label="View actions"
          actions={[
            { id: 'zoom', label: 'Zoom to all features', icon: viewActionIcons.zoomAll },
            { id: 'table', label: 'Attribute table', icon: viewActionIcons.table, disabled: true },
          ]}
        />
      </ViewItem>,
    );
    expect(screen.getByText('Protected areas')).toBeInTheDocument();
    expect(screen.getByText('Public')).toHaveClass('sr-only');
    expect(screen.getByText('Metadata issue')).toHaveClass('sr-only');
    expect(screen.getByRole('group', { name: 'View actions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Attribute table' })).toBeDisabled();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('feature popup', () => {
  it('lists attributes per view, or the no-value text', async () => {
    const { container } = render(
      <FeaturePopup
        label="Feature information"
        noValue="[ No value ]"
        blocks={[
          { id: 'a', title: 'Mangroves', attributes: [['area', '12 km²']] },
          { id: 'b', title: 'Rivers', attributes: [] },
        ]}
      />,
    );
    expect(screen.getByRole('region', { name: 'Feature information' })).toBeInTheDocument();
    expect(screen.getByText('12 km²')).toBeInTheDocument();
    expect(screen.getByText('[ No value ]')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
