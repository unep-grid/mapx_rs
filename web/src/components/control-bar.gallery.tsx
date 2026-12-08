// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import { ControlBar, ControlDivider, ControlGroup } from './control-bar';
import { IconButton } from './icon-button';
import { playbackIcons as I, viewActionIcons } from './icons';
import { SegmentedControl } from './segmented-control';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';

function Example() {
  // #region bar
  const [mode, setMode] = useState('time');
  const [loop, setLoop] = useState(true);
  const [speed, setSpeed] = useState('4');
  const Style = viewActionIcons.style;
  return (
    <div className="w-full max-w-lg" {...sid('control-bar/player')}>
      <ControlBar>
        <ControlGroup label="Playback">
          <IconButton aria-label="Previous step">
            <I.previous aria-hidden="true" />
          </IconButton>
          <IconButton aria-label="Play" disabled>
            <I.play aria-hidden="true" />
          </IconButton>
          <IconButton aria-label="Next step">
            <I.next aria-hidden="true" />
          </IconButton>
        </ControlGroup>
        <ControlDivider />
        <ControlGroup label="Tools">
          <IconButton aria-label="Loop" aria-pressed={loop} onClick={() => setLoop(!loop)}>
            <I.loop aria-hidden="true" />
          </IconButton>
          <IconButton aria-label="Pick a point on the map">
            <I.pick aria-hidden="true" />
          </IconButton>
        </ControlGroup>
        <ControlDivider />
        <ControlGroup label="More">
          <IconButton aria-label="Set the style of this view">
            <Style aria-hidden="true" />
          </IconButton>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton aria-label="More settings">
                <I.more aria-hidden="true" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Speed</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={speed} onValueChange={setSpeed}>
                <DropdownMenuRadioItem value="1">1 per second</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="4">4 per second</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="8">8 per second</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </ControlGroup>
        <div className="ms-auto">
          <SegmentedControl
            aria-label="Values"
            value={mode}
            onValueChange={setMode}
            options={[
              { value: 'time', label: 'Over time' },
              { value: 'depth', label: 'By depth' },
            ]}
          />
        </div>
      </ControlBar>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'control-bar',
  name: 'Control bar',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/control-bar.tsx',
  purpose: 'The controls of a widget or a player on one line, in named groups parted by rules.',
  use: ['The bottom of the 4D cube widget: playback, tools, the values shown, a menu.'],
  dontUse: [
    'The actions of a view card: its action bar.',
    'A form: buttons in the footer of its window or dialog.',
  ],
  a11y: [
    'Each group is a named group; the rules between them are decorative.',
    'Controls keep their own keys (a segmented control moves with the arrows).',
  ],
  tokens: ['border (rule above, dividers)'],
  decision: {
    choice:
      'Groups named and parted by thin rules, a menu pushed to the end; icon buttons without border.',
    why: 'A player needs many small controls in little room: borders on each would crowd it; the rules and groups already part them.',
  },
  exports: ['ControlBar', 'ControlGroup', 'ControlDivider'],
  examples: [{ id: 'player', title: 'Player', render: () => <Example /> }],
});
