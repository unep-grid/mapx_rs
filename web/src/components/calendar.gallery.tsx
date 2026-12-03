// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import { Calendar } from './calendar';

const DAY = 86_400_000;
/** Daily steps with a gap of a week, then a day of six-hourly steps. */
const DATES = [
  ...Array.from({ length: 12 }, (_, i) => Date.UTC(2026, 10, 5) + i * DAY),
  ...Array.from({ length: 8 }, (_, i) => Date.UTC(2026, 10, 24) + i * DAY),
  ...[0, 6, 12, 18].map((h) => Date.UTC(2026, 11, 3, h)),
];

function Example() {
  // #region steps
  const [value, setValue] = useState(Date.UTC(2026, 10, 28));
  return (
    <div {...sid('calendar/steps')}>
      <Calendar
        dates={DATES}
        value={value}
        onChange={setValue}
        language="en"
        label="Dates with data"
        previousLabel="Previous month"
        nextLabel="Next month"
        timesLabel="Times of the day"
      />
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'calendar',
  name: 'Calendar',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/calendar.tsx',
  purpose: 'Choose a step of a time axis by its day (and time), only days with data active.',
  use: ['The date of the 4D cube widget, in a popover.'],
  dontUse: [
    'A free date (a form field): an input of type date.',
    'Stepping one at a time: the playback buttons.',
  ],
  a11y: [
    'A grid named by what it chooses; each day a button named by its full date, the chosen one pressed.',
    'Arrow keys move a day or a week, Page Up / Page Down a month, Home / End to the first or last step.',
    'Days without data stay focusable but do nothing (aria-disabled), so the keys never get stuck.',
  ],
  tokens: ['primary (chosen day)', 'muted-foreground (days without data)', 'accent (hover)'],
  decision: {
    choice: 'A month grid in UTC, Monday first; the times of a day listed under it.',
    why: 'Data steps are UTC and irregular: the days that have data must read at a glance.',
  },
  exports: ['dayOf', 'monthGrid', 'CalendarProps', 'Calendar'],
  examples: [
    { id: 'steps', title: 'Steps with a gap and an hourly day', render: () => <Example /> },
  ],
});
