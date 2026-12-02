// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { forced, Row, sid } from '@/gallery/parts';

import { viewActionIcons } from './icons';
import type { ViewBadge } from './view-badge';
import {
  type ViewKind,
  ViewActionBar,
  ViewDescription,
  ViewItem,
  ViewLegend,
  ViewSection,
} from './view-item';

const BADGE_LABELS: Record<ViewBadge, string> = {
  public: 'Public',
  shared: 'Shared',
  temporary: 'Temporary',
  local: 'Local',
  metadata: 'Metadata',
  issue: 'Metadata issue',
  editable: 'Editable',
  restricted: 'Restricted',
  stats: 'Stats',
};

const item = (kind: ViewKind, on: boolean, title: string, badges: ViewBadge[], id: string) => (
  <ViewItem
    kind={kind}
    on={on}
    title={title}
    badges={badges}
    badgeLabels={BADGE_LABELS}
    {...sid(id)}
  />
);

export default defineEntry({
  id: 'view-item',
  name: 'View item',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/view-item.tsx',
  board: '03, 04',
  purpose:
    'A view in the list: ring toggle, title, badges; open, its legend, description and action bar.',
  use: [
    'The views list. Reading UI of a view goes in its card: legend, description, actions, settings.',
  ],
  dontUse: ['Editing a view: its editor window, opened from the action bar.'],
  anatomy: [
    { part: 'ring toggle', role: 'In the view type colour; thicker when on or hovered.' },
    { part: 'badges', role: 'Muted icons with names: public, shared, metadata, issue…' },
    { part: 'legend, description', role: 'Shown when the card is open.' },
    { part: 'action bar', role: 'Icon actions of the view; editors open windows.' },
  ],
  a11y: [
    'The ring is a toggle button (aria-pressed); badges are named; the action bar is a toolbar.',
  ],
  tokens: ['view-vt, view-rt, view-gj, view-sm, view-cc', 'muted-foreground (badges)'],
  decision: {
    choice: 'Everything to read about a view is in its card; editing opens a window.',
    why: 'User, 2026-11-29: editors never inline in the list.',
  },
  exports: [
    'ViewKind',
    'RingToggle',
    'ViewItemProps',
    'ViewItem',
    'ViewSection',
    'LegendRule',
    'ViewLegend',
    'ViewDescription',
    'ViewAction',
    'ViewActionBar',
    'LegendEntry',
  ],
  examples: [
    {
      id: 'closed',
      title: 'Closed: ring toggle in the view type colour, title, badges',
      render: () => (
        // #region closed
        <Row label="Each view type, off and on, hovered" className="flex-col items-stretch">
          {item(
            'vt',
            false,
            'The World Database on Protected Areas (WDPA)',
            ['public', 'issue', 'shared', 'metadata', 'stats'],
            'view-item/vt/off',
          )}
          {item('vt', true, 'Iceland numeric test', ['public', 'metadata'], 'view-item/vt/on')}
          {item('rt', false, 'Forest cover 2020', ['public', 'restricted'], 'view-item/rt/off')}
          {item('gj', false, 'two_squares.geojson', [], 'view-item/gj/off')}
          {item('sm', false, 'Drought in the Sahel', ['shared'], 'view-item/sm/off')}
          {item('cc', false, 'Live wildfire hotspots', ['issue'], 'view-item/cc/off')}
          {item('vp', false, 'Heat map (PMTiles)', ['metadata'], 'view-item/vp/off')}
          {item('vr', false, 'Elevation (COG)', [], 'view-item/vr/off')}
          <div {...forced('hover')} {...sid('view-item/hover')}>
            <ViewItem
              kind="vt"
              on={false}
              title="Hovered: thicker ring, badges in colour"
              badges={['public', 'metadata']}
              badgeLabels={BADGE_LABELS}
            />
          </div>
        </Row>
        // #endregion
      ),
    },
    {
      id: 'open',
      title: 'Open: legend, description, action bar',
      render: () => (
        // #region open
        <ViewItem
          kind="vt"
          on
          title="Geology (USGS)"
          badges={['public', 'issue', 'restricted', 'metadata', 'stats']}
          badgeLabels={BADGE_LABELS}
          {...sid('view-item/open')}>
          <ViewSection label="Legend">
            <ViewLegend
              label="Legend of Geology (USGS)"
              rules={[
                { label: 'c2-1', swatch: 'var(--mx_ui_view_rt)' },
                { label: 'qh-qp3', swatch: 'var(--mx_ui_view_vt)' },
                { label: 'qp-ng', swatch: 'var(--mx_ui_view_sm)' },
                { label: 'qp2-1', swatch: 'var(--mx_ui_view_gj)' },
                { label: 'qh', swatch: 'var(--mx_ui_view_cc)' },
              ]}
            />
          </ViewSection>
          <ViewDescription>
            Summary: Digital map showing geological units for Afghanistan, downloaded from the USGS
            website.
          </ViewDescription>
          <ViewActionBar
            label="View actions"
            actions={[
              { id: 'zoom-all', label: 'Zoom to all features', icon: viewActionIcons.zoomAll },
              { id: 'reset', label: 'Reset', icon: viewActionIcons.reset },
              { id: 'settings', label: 'Settings', icon: viewActionIcons.settings },
              { id: 'download', label: 'Download', icon: viewActionIcons.download },
              { id: 'table', label: 'Attribute table', icon: viewActionIcons.table },
            ]}
          />
        </ViewItem>
        // #endregion
      ),
    },
  ],
});
