// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/catalog/entry';
import { forced, Row, sid } from '@/catalog/parts';

import { controlIcons } from './icons';
import { ControlGroup, MapControlButton } from './map-control';

export default defineEntry({
  id: 'map-control',
  name: 'Map control',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/map-control.tsx',
  board: '03, 05',
  purpose: 'The 40 px round buttons over the map, in the two-column controls panel.',
  use: [
    'Map tools and toggles: zoom, rotate, themes, fullscreen, globe, tools that open a window.',
  ],
  dontUse: ['Actions inside a window or panel: Button or Icon button.'],
  variants: [
    { name: 'rest', when: 'An action.' },
    { name: 'pressed', when: 'A toggle that is on: filled (aria-pressed).' },
  ],
  a11y: ['Named (label), a tooltip repeats it; toggles expose aria-pressed.'],
  tokens: ['background', 'foreground (pressed fill)', 'shadow'],
  decision: {
    choice: 'Controls live only in the controls panel.',
    why: 'Board 05: the map keeps its edges clear.',
  },
  exports: ['MapControlButtonProps', 'MapControlButton', 'ControlGroupProps', 'ControlGroup'],
  examples: [
    {
      id: 'states',
      title: '40 px circle; filled = active toggle',
      render: () => (
        // #region states
        <Row label="Rest, hover, focus, pressed, disabled">
          <MapControlButton
            label="Zoom in"
            icon={controlIcons.zoomIn}
            {...sid('map-control/rest')}
          />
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
        // #endregion
      ),
    },
    {
      id: 'group',
      title: 'Control group: 2 columns, 120 px, padding 10, gap 5',
      render: () => (
        // #region group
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
        // #endregion
      ),
    },
  ],
});
