// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { Slider } from './ui/slider';

describe('Slider', () => {
  it('moves with the arrow keys and reports the value', () => {
    const onValueChange = vi.fn();
    render(
      <Slider
        defaultValue={[40]}
        step={10}
        thumbLabels={['Opacity']}
        onValueChange={onValueChange}
      />,
    );
    const thumb = screen.getByRole('slider', { name: 'Opacity' });
    expect(thumb).toHaveAttribute('aria-valuenow', '40');
    fireEvent.keyDown(thumb, { key: 'ArrowRight' });
    expect(onValueChange).toHaveBeenLastCalledWith([50]);
    expect(thumb).toHaveAttribute('aria-valuenow', '50');
    fireEvent.keyDown(thumb, { key: 'Home' });
    expect(thumb).toHaveAttribute('aria-valuenow', '0');
  });

  it('renders one thumb per value for a range', () => {
    render(<Slider defaultValue={[10, 80]} thumbLabels={['Minimum', 'Maximum']} />);
    expect(screen.getAllByRole('slider')).toHaveLength(2);
    expect(screen.getByRole('slider', { name: 'Maximum' })).toHaveAttribute('aria-valuenow', '80');
  });

  it('has no axe violations', async () => {
    render(
      <>
        <Slider defaultValue={[30]} thumbLabels={['Opacity']} />
        <Slider defaultValue={[10, 80]} thumbLabels={['Minimum', 'Maximum']} />
        <Slider defaultValue={[50]} thumbLabels={['Disabled']} disabled />
      </>,
    );
    expect(await axeViolations()).toEqual([]);
  });
});

describe('Slider names', () => {
  it('moves aria-label from the slider to its thumb', () => {
    render(<Slider aria-label="Opacity" defaultValue={[30]} />);
    expect(screen.getByRole('slider')).toHaveAccessibleName('Opacity');
  });

  it('moves aria-labelledby from the slider to its thumb', () => {
    render(
      <>
        <span id="lbl">Year</span>
        <Slider aria-labelledby="lbl" defaultValue={[30]} />
      </>,
    );
    expect(screen.getByRole('slider')).toHaveAccessibleName('Year');
  });

  it('names every thumb of a range', () => {
    render(<Slider defaultValue={[10, 80]} thumbLabels={['From', 'To']} />);
    expect(screen.getAllByRole('slider').map((t) => t.getAttribute('aria-label'))).toEqual([
      'From',
      'To',
    ]);
  });

  it('refuses a range without a name per thumb', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Slider aria-label="Years" defaultValue={[10, 80]} />)).toThrow(
      /thumbLabels/,
    );
    vi.restoreAllMocks();
  });
});
