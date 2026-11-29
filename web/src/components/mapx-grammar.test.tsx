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
import {
  RingToggle,
  ViewActionBar,
  ViewDescription,
  ViewItem,
  ViewLegend,
  ViewSection,
} from './view-item';

const BADGE_LABELS = {
  public: 'Public',
  shared: 'Shared',
  temporary: 'Temporary',
  local: 'Local',
  metadata: 'Metadata',
  issue: 'Metadata issue',
  editable: 'Editable',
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
    expect(screen.getByRole('group', { name: 'Map controls' }).className).toContain(
      'grid-cols-[40px_40px]',
    );
    const zoom = screen.getByRole('button', { name: 'Zoom in' });
    expect(zoom).not.toHaveAttribute('aria-pressed');
    fireEvent.click(zoom);
    expect(onClick).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Toggle dark theme' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(zoom.className).toContain('size-10');
    expect(zoom.className).toContain('rounded-full');
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('panel handle', () => {
  it('names and controls its panel, and shows a counter', async () => {
    const { container } = render(
      <>
        <PanelHandle label="Main panel" icon={panelIcons.mainHandle} expanded controls="main" />
        <PanelHandle
          label="Notifications"
          icon={panelIcons.notifications}
          expanded={false}
          controls="nc"
          count={3}
        />
        <div id="main" />
        <div id="nc" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Main panel' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Notifications, 3' })).toHaveAttribute(
      'aria-controls',
      'nc',
    );
    expect(screen.getByText('3')).toHaveAttribute('aria-hidden', 'true');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('merges with its open panel when attached: one surface, no gap, a curved join', () => {
    const { rerender } = render(
      <PanelHandle
        label="Controls panel"
        icon={panelIcons.controlsHandle}
        expanded
        attached
        controls="c"
      />,
    );
    const handle = screen.getByRole('button', { name: 'Controls panel' });
    expect(handle).toHaveAttribute('data-attached', 'true');
    expect(handle.className).toContain('rounded-b-none');
    expect(handle.className).toContain('bg-surface-transparent');
    expect(handle.className).toContain('shadow-none');
    // Closed, it is a plain handle again.
    rerender(
      <PanelHandle
        label="Controls panel"
        icon={panelIcons.controlsHandle}
        expanded={false}
        attached
        controls="c"
      />,
    );
    expect(screen.getByRole('button', { name: 'Controls panel' })).not.toHaveAttribute(
      'data-attached',
    );
  });

  it('uses distinct icons: layers for the views panel, a menu for the map controls', () => {
    expect(panelIcons.mainHandle).not.toBe(panelIcons.controlsHandle);
    expect(panelIcons.mainHandle.displayName).toMatch(/Layers/);
    expect(panelIcons.controlsHandle.displayName).toMatch(/Menu/);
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
    expect(document.querySelector('[data-slot="ring-toggle"]')?.className).toContain(
      'border-[5px]',
    );
    expect(document.querySelector('[data-slot="ring-toggle"]')?.className).toContain(
      'border-view-vt-on',
    );
  });

  it('shows title and named badges closed, legend and action bar open', async () => {
    const { container } = render(
      <ViewItem
        title="Protected areas"
        kind="vt"
        on
        badges={['public', 'issue']}
        badgeLabels={BADGE_LABELS}>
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
    expect(screen.getByRole('button', { name: 'Attribute table' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('open view item parts (mx_view_toggle.css)', () => {
  it('lists legend rules as swatch and label, scrolling past six rows', async () => {
    const { container } = render(
      <ViewSection label="Legend">
        <ViewLegend
          label="Legend of Geology"
          rules={[
            { label: 'c2-1', swatch: 'var(--mx_ui_view_vt)' },
            { label: 'qh-qp3', swatch: 'var(--mx_ui_view_rt)' },
          ]}
        />
      </ViewSection>,
    );
    const list = screen.getByRole('list', { name: 'Legend of Geology' });
    expect(list.className).toContain('max-h-[156px]');
    expect(list.className).toContain('overflow-y-auto');
    const items = screen.getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual(['c2-1', 'qh-qp3']);
    expect(items[0]?.className).toContain('hover:bg-surface-contrast');
    const swatch = items[0]?.querySelector<HTMLElement>('[data-slot="legend-swatch"]');
    expect(swatch?.style.backgroundColor).toBe('var(--mx_ui_view_vt)');
    expect(swatch).toHaveAttribute('aria-hidden', 'true');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('frames the description between rules, scrolling when long', () => {
    render(<ViewDescription>Digital map of geological units.</ViewDescription>);
    const d = screen.getByText('Digital map of geological units.');
    expect(d.className).toContain('border-y');
    expect(d.className).toContain('max-h-[220px]');
  });

  it('shows the action bar faded until hovered or focused', () => {
    render(
      <ViewActionBar
        label="View actions"
        actions={[{ id: 'zoom', label: 'Zoom to all features', icon: viewActionIcons.zoomAll }]}
      />,
    );
    const b = screen.getByRole('button', { name: 'Zoom to all features' });
    expect(b.className).toContain('opacity-50');
    expect(b.className).toContain('hover:opacity-100');
    expect(b.className).toContain('focus-visible:opacity-100');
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
