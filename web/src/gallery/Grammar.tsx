// SPDX-License-Identifier: GPL-3.0-or-later
// MapX grammar (boards 02–05): the type scale and the components specific to
// MapX, in every state, ahead of the generic components.
import { FeaturePopup } from '@/components/feature-popup';
import { controlIcons, panelIcons, viewActionIcons } from '@/components/icons';
import { ListButton, ListGroup } from '@/components/list-button';
import { ControlGroup, MapControlButton } from '@/components/map-control';
import { PanelHandle } from '@/components/panel-handle';
import {
  type ViewBadge,
  type ViewKind,
  ViewActionBar,
  ViewDescription,
  ViewItem,
  ViewLegend,
  ViewSection,
} from '@/components/view-item';

import { forced } from './force-state';
import { Row, Section, Specimen } from './parts';
import { sid } from './sid';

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

function TypographySection() {
  const sample = 'The World Database on Protected Areas';
  return (
    <Section name="Typography">
      <Row
        label="Noto Sans, one weight; hierarchy from size, case and the faded colour (board 02)"
        className="flex-col items-start gap-2">
        <p className="text-title uppercase" {...sid('type/title')}>
          Home
        </p>
        <p className="text-body" {...sid('type/body')}>
          {sample} · body 14.44 / 20.6
        </p>
        <p className="text-control" {...sid('type/control')}>
          Toggle dark theme · control 14 / 20
        </p>
        <p className="text-small" {...sid('type/small')}>
          Version 2016.1. The biodiversity hotspots are regions… · secondary 13 / 18.6
        </p>
        <p className="text-attribution" {...sid('type/attribution')}>
          © UNEP/GRID MapX | © OpenStreetMap contributors · attribution 12 / 20
        </p>
        <p className="text-meta" {...sid('type/meta')}>
          Version 1.14.3 · meta 11.7 / 16.7
        </p>
        <p className="text-small text-muted-foreground" {...sid('type/faded')}>
          Filter views within current project… · faded text
        </p>
        <a className="text-small text-link" href="#gallery-top" {...sid('type/link')}>
          Version 1.14.3 · link
        </a>
        <p className="flex flex-wrap gap-4 text-body" {...sid('type/scripts')}>
          <span lang="en">Protected areas</span>
          <span lang="ru">Охраняемые территории</span>
          <span lang="zh">保护区</span>
          <span lang="ar" dir="rtl">
            المناطق المحمية
          </span>
          <span lang="bn">সংরক্ষিত এলাকা</span>
          <span lang="hy">Պահպանվող տարածքներ</span>
        </p>
      </Row>
    </Section>
  );
}

function MapControlSection() {
  return (
    <Section name="Map control">
      <Row label="40 px circle; filled = active toggle (board 03)">
        <MapControlButton label="Zoom in" icon={controlIcons.zoomIn} {...sid('map-control/rest')} />
        <MapControlButton
          label="Zoom out"
          icon={controlIcons.zoomOut}
          {...forced('hover')}
          {...sid('map-control/hover')}
        />
        <MapControlButton
          label="Geocoder"
          icon={controlIcons.geocoder}
          {...forced('focus-visible')}
          {...sid('map-control/focus')}
        />
        <MapControlButton
          label="Toggle vegetation cover theme"
          icon={controlIcons.vegetation}
          pressed
          {...sid('map-control/pressed')}
        />
        <MapControlButton
          label="Map composer"
          icon={controlIcons.composer}
          disabled
          {...sid('map-control/disabled')}
        />
      </Row>
      <Row label="Control group: 2 columns, 120 px, padding 10, gap 5 (board 05)">
        <ControlGroup label="Map controls" {...sid('map-control/group')}>
          <MapControlButton label="Zoom in" icon={controlIcons.zoomIn} />
          <MapControlButton label="Zoom out" icon={controlIcons.zoomOut} />
          <MapControlButton label="Rotate the map to the left" icon={controlIcons.rotateLeft} />
          <MapControlButton label="Rotate the map to the right" icon={controlIcons.rotateRight} />
          <MapControlButton
            label="Reset the tilt and orientation of the map"
            icon={controlIcons.north}
          />
          <MapControlButton
            label="Display the app in fullscreen mode"
            icon={controlIcons.fullscreen}
          />
          <MapControlButton label="Toggle dark theme" icon={controlIcons.dark} />
          <MapControlButton label="Toggle water theme" icon={controlIcons.water} pressed />
          <MapControlButton label="Use globe mode" icon={controlIcons.globe} />
          <MapControlButton label="About" icon={controlIcons.about} />
        </ControlGroup>
      </Row>
    </Section>
  );
}

function PanelHandleSection() {
  return (
    <Section name="Panel handle">
      <Row label="40 × 40, radius 10: shows or hides one floating panel (board 05); static previews, the live handles are in the shell">
        <Specimen>
          <PanelHandle
            label="Main panel (closed)"
            icon={panelIcons.mainHandle}
            expanded={false}
            controls="gallery-top"
            {...sid('panel-handle/closed')}
          />
          <PanelHandle
            label="Main panel (open)"
            icon={panelIcons.mainHandle}
            expanded
            controls="gallery-top"
            {...sid('panel-handle/open')}
          />
          <PanelHandle
            label="Controls panel"
            icon={panelIcons.controlsHandle}
            expanded
            controls="gallery-top"
            {...forced('hover')}
            {...sid('panel-handle/hover')}
          />
          <PanelHandle
            label="Controls panel (focus)"
            icon={panelIcons.controlsHandle}
            expanded
            controls="gallery-top"
            {...forced('focus-visible')}
            {...sid('panel-handle/focus')}
          />
          <PanelHandle
            label="Notifications"
            icon={panelIcons.notifications}
            expanded={false}
            controls="gallery-top"
            count={4}
            {...sid('panel-handle/count')}
          />
        </Specimen>
      </Row>
      <Row label="Attached: open, the controls handle and its panel are one surface, joined by a curve">
        <div className="flex flex-col items-end" {...sid('panel-handle/attached')}>
          <PanelHandle
            label="Controls panel (attached)"
            icon={panelIcons.controlsHandle}
            expanded
            attached
            controls="gallery-top"
          />
          <ControlGroup label="Map controls (sample)" className="rounded-se-none">
            <MapControlButton label="Zoom in" icon={controlIcons.zoomIn} />
            <MapControlButton label="Zoom out" icon={controlIcons.zoomOut} />
          </ControlGroup>
        </div>
      </Row>
      <Row label="Attached above: the notifications panel opens above its handle (bottom start corner)">
        <div className="flex flex-col-reverse items-start" {...sid('panel-handle/attached-above')}>
          <PanelHandle
            label="Notifications (attached)"
            icon={panelIcons.notifications}
            expanded
            attached
            above
            controls="gallery-top"
          />
          <div className="w-56 rounded-lg rounded-es-none bg-background p-3 text-small">
            Panel sample
          </div>
        </div>
      </Row>
    </Section>
  );
}

function viewItem(kind: ViewKind, on: boolean, title: string, badges: ViewBadge[], id: string) {
  return (
    <ViewItem
      kind={kind}
      on={on}
      title={title}
      badges={badges}
      badgeLabels={BADGE_LABELS}
      {...sid(id)}
    />
  );
}

function ViewItemSection() {
  return (
    <Section name="View item">
      <Row
        label="Closed: ring toggle in the view type colour, title, badges (boards 03, 04)"
        className="flex-col items-stretch">
        {viewItem(
          'vt',
          false,
          'The World Database on Protected Areas (WDPA)',
          ['public', 'issue', 'shared', 'metadata', 'stats'],
          'view-item/vt/off',
        )}
        {viewItem('vt', true, 'Iceland numeric test', ['public', 'metadata'], 'view-item/vt/on')}
        {viewItem('rt', false, 'Forest cover 2020', ['public', 'restricted'], 'view-item/rt/off')}
        {viewItem('gj', false, 'two_squares.geojson', [], 'view-item/gj/off')}
        {viewItem('sm', false, 'Drought in the Sahel', ['shared'], 'view-item/sm/off')}
        {viewItem('cc', false, 'Live wildfire hotspots', ['issue'], 'view-item/cc/off')}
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
      <Row label="Open: legend, description, action bar" className="flex-col items-stretch">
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
                { label: 'pg', swatch: 'var(--mx_ui_background_contrast)' },
                { label: 'n1', swatch: 'var(--mx_ui_link)' },
              ]}
            />
          </ViewSection>
          <ViewDescription>
            Summary: Digital map showing geological units for Afghanistan. Description: Digital map
            showing geological units for Afghanistan and downloaded from the USGS website.
          </ViewDescription>
          <ViewActionBar
            label="View actions"
            actions={[
              { id: 'zoom-all', label: 'Zoom to all features', icon: viewActionIcons.zoomAll },
              {
                id: 'zoom-features',
                label: 'Zoom on displayed features',
                icon: viewActionIcons.zoomFeatures,
              },
              { id: 'reset', label: 'Reset', icon: viewActionIcons.reset },
              { id: 'settings', label: 'Settings', icon: viewActionIcons.settings },
              { id: 'download', label: 'Download', icon: viewActionIcons.download },
              { id: 'code', label: 'Embed code', icon: viewActionIcons.code },
              { id: 'table', label: 'Attribute table', icon: viewActionIcons.table },
            ]}
          />
        </ViewItem>
      </Row>
    </Section>
  );
}

function ListButtonSection() {
  return (
    <Section name="List button">
      <Row
        label="Label first, icon last; grouped in the Toolbox (board 04)"
        className="max-w-md flex-col items-stretch">
        <ListButton icon={panelIcons.urlMirror} {...sid('list-button/rest')}>
          URL Mirror helper
        </ListButton>
        <ListButton icon={panelIcons.clearCache} {...forced('hover')} {...sid('list-button/hover')}>
          Clear cached data
        </ListButton>
        <ListButton
          icon={panelIcons.resetPanels}
          {...forced('focus-visible')}
          {...sid('list-button/focus')}>
          Reset default panel sizes
        </ListButton>
        <ListButton icon={panelIcons.apiKey} disabled {...sid('list-button/disabled')}>
          Get search API key and configuration
        </ListButton>
        <div {...sid('list-button/group')}>
          <ListGroup title="Utilities">
            <ListButton icon={panelIcons.urlMirror}>URL Mirror helper</ListButton>
            <ListButton icon={panelIcons.clearCache}>Clear cached data</ListButton>
          </ListGroup>
        </div>
      </Row>
    </Section>
  );
}

function FeaturePopupSection() {
  return (
    <Section name="Feature popup">
      <Row label="One block per active view, after a map click (boards 04, 05)">
        <div {...sid('feature-popup/values')}>
          <FeaturePopup
            label="Feature information"
            noValue="[ No value ]"
            blocks={[
              { id: 'a', title: 'iceland numeric test', attributes: [] },
              {
                id: 'b',
                title: 'bateaux',
                attributes: [
                  ['name', 'Lac Léman'],
                  ['area', '580 km²'],
                ],
              },
              { id: 'c', title: 'two squares', attributes: [] },
            ]}
          />
        </div>
      </Row>
    </Section>
  );
}

export function GrammarSections() {
  return (
    <>
      <TypographySection />
      <MapControlSection />
      <PanelHandleSection />
      <ViewItemSection />
      <ListButtonSection />
      <FeaturePopupSection />
    </>
  );
}
