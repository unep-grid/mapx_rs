// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from '@testing-library/react';
import { Play } from 'lucide-react';

import { axeViolations } from '@/test/axe';

import { ControlBar, ControlDivider, ControlGroup } from './control-bar';
import { IconButton } from './icon-button';

describe('ControlBar', () => {
  it('names its groups and draws its icon buttons without border', async () => {
    render(
      <>
        <ControlBar>
          <ControlGroup label="Playback">
            <IconButton aria-label="Play">
              <Play aria-hidden="true" />
            </IconButton>
          </ControlGroup>
          <ControlDivider />
          <ControlGroup label="More" end>
            <IconButton aria-label="Loop" aria-pressed>
              <Play aria-hidden="true" />
            </IconButton>
          </ControlGroup>
        </ControlBar>
        <IconButton aria-label="Outside">
          <Play aria-hidden="true" />
        </IconButton>
      </>,
    );
    expect(screen.getByRole('group', { name: 'Playback' })).toContainElement(
      screen.getByRole('button', { name: 'Play' }),
    );
    expect(screen.getByRole('button', { name: 'Play' })).toHaveClass('border-transparent');
    expect(screen.getByRole('button', { name: 'Loop' })).toHaveClass('aria-pressed:text-ring');
    expect(screen.getByRole('button', { name: 'Outside' })).not.toHaveClass('border-transparent');
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
