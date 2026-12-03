// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, within } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { ScrubChart } from './scrub-chart';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 1);
const STEPS = [T0, T0 + DAY, T0 + 2 * DAY, T0 + 9 * DAY];
const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);

describe('ScrubChart', () => {
  it('is a slider along time: keys move a step, the hint says what to do without values', async () => {
    const onIndexChange = vi.fn();
    render(
      <ScrubChart
        along="time"
        steps={STEPS}
        index={1}
        onIndexChange={onIndexChange}
        formatStep={date}
        formatValue={String}
        label="Date shown"
        hint="Pick a point on the map"
        axisName="Date"
        valueName="Value"
      />,
    );
    const slider = screen.getByRole('slider', { name: 'Date shown' });
    expect(slider).toHaveAttribute('aria-valuetext', '2026-11-02');
    expect(slider).toHaveAccessibleDescription('Pick a point on the map');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
    fireEvent.keyDown(slider, { key: 'End' });
    expect(onIndexChange).toHaveBeenLastCalledWith(3);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('breaks the curve where a step has no value', () => {
    const size = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ width: 400, height: 200, top: 0, left: 0 } as DOMRect);
    const { container } = render(
      <ScrubChart
        along="time"
        steps={STEPS}
        index={0}
        onIndexChange={() => {}}
        formatStep={date}
        points={STEPS.map((axis, k) => ({ axis, value: k === 2 ? Number.NaN : k }))}
        formatValue={String}
        label="Date shown"
        axisName="Date"
        valueName="Value"
      />,
    );
    size.mockRestore();
    const d = container.querySelector('path')?.getAttribute('d') ?? '';
    expect(d.match(/M/g)).toHaveLength(2);
  });

  it('runs down along depth and reads its values to screen readers', async () => {
    const onIndexChange = vi.fn();
    render(
      <ScrubChart
        along="depth"
        steps={[-0.5, -15.8, -77.9]}
        index={0}
        onIndexChange={onIndexChange}
        formatStep={(d) => `${d} m`}
        points={[
          { axis: -0.5, value: 20 },
          { axis: -15.8, value: 18 },
          { axis: -77.9, value: 12 },
        ]}
        formatValue={(v) => `${v} °C`}
        label="Depth shown"
        chartLabel="By depth, at 41.9° N, 7° E"
        hint="Pick a point on the map"
        axisName="Depth"
        valueName="Value"
      />,
    );
    const slider = screen.getByRole('slider', { name: 'Depth shown' });
    expect(slider).toHaveAttribute('aria-orientation', 'vertical');
    fireEvent.keyDown(slider, { key: 'ArrowDown' });
    expect(onIndexChange).toHaveBeenLastCalledWith(1);
    const table = screen.getByRole('table', { name: 'By depth, at 41.9° N, 7° E' });
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(screen.queryByText('Pick a point on the map')).not.toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
