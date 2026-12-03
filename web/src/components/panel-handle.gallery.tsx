// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { forced, Row, sid, Specimen } from '@/gallery/parts';

import { controlIcons, panelIcons } from './icons';
import { ControlGroup, MapControlButton } from './map-control';
import { PanelHandle } from './panel-handle';

export default defineEntry({
  id: 'panel-handle',
  name: 'Panel handle',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/panel-handle.tsx',
  board: '05',
  purpose:
    'The 40 × 40 square that shows or hides one floating panel; attached, it merges with its open panel.',
  use: ['The main panel, the controls panel, the notifications panel, the dashboard.'],
  dontUse: ['Opening a window: a map control or a list button.'],
  a11y: ['aria-expanded and aria-controls; a counter is part of its name.'],
  tokens: ['background', 'shadow', 'ring (focus)', 'radius 10'],
  decision: { choice: 'One handle per floating panel, in a corner.', why: 'Board 05 layout.' },
  exports: ['PanelHandleProps', 'PanelHandle'],
  examples: [
    {
      id: 'states',
      title: 'Closed, open, hover, focus, with a counter (static: the live ones are in the shell)',
      render: () => (
        // #region states
        <Specimen>
          <PanelHandle
            label="Main panel (closed)"
            icon={panelIcons.mainHandle}
            expanded={false}
            controls="gallery-main"
            {...sid('panel-handle/closed')}
          />
          <PanelHandle
            label="Main panel (open)"
            icon={panelIcons.mainHandle}
            expanded
            controls="gallery-main"
            {...sid('panel-handle/open')}
          />
          <PanelHandle
            label="Controls panel"
            icon={panelIcons.controlsHandle}
            expanded
            controls="gallery-main"
            {...forced('hover')}
            {...sid('panel-handle/hover')}
          />
          <PanelHandle
            label="Controls panel (focus)"
            icon={panelIcons.controlsHandle}
            expanded
            controls="gallery-main"
            {...forced('focus-visible')}
            {...sid('panel-handle/focus')}
          />
          <PanelHandle
            label="Notifications"
            icon={panelIcons.notifications}
            expanded={false}
            controls="gallery-main"
            count={4}
            {...sid('panel-handle/count')}
          />
        </Specimen>
        // #endregion
      ),
    },
    {
      id: 'attached',
      title:
        'Attached: the handle and its open panel are one surface (controls; notifications on the solid surface; dashboard at the end edge)',
      render: () => (
        // #region attached
        <Specimen>
          <Row label="Attached below, above at the start, above at the end">
            <div className="flex flex-col items-end" {...sid('panel-handle/attached')}>
              <PanelHandle
                label="Controls panel (attached)"
                icon={panelIcons.controlsHandle}
                expanded
                attached
                controls="gallery-main"
              />
              <ControlGroup label="Map controls (sample)" className="rounded-se-none">
                <MapControlButton label="Zoom in" icon={controlIcons.zoomIn} />
                <MapControlButton label="Zoom out" icon={controlIcons.zoomOut} />
              </ControlGroup>
            </div>
            <div
              className="flex flex-col-reverse items-start"
              {...sid('panel-handle/attached-above')}>
              <PanelHandle
                label="Notifications (attached)"
                icon={panelIcons.notifications}
                expanded
                attached
                above
                controls="gallery-main"
              />
              <div className="w-56 rounded-lg rounded-es-none bg-background p-3 text-small">
                Panel sample
              </div>
            </div>
            <div
              className="flex flex-col-reverse items-end"
              {...sid('panel-handle/attached-above-end')}>
              <PanelHandle
                label="Dashboard (attached)"
                icon={panelIcons.dashboard}
                expanded
                attached
                above
                edge="end"
                surface="transparent"
                controls="gallery-main"
              />
              <div className="w-56 rounded-lg rounded-ee-none bg-surface-transparent p-3 text-small">
                Panel sample
              </div>
            </div>
          </Row>
        </Specimen>
        // #endregion
      ),
    },
  ],
});
