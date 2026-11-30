// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

import { Progress } from './progress';

export default defineEntry({
  id: 'progress',
  name: 'Progress',
  group: 'Feedback',
  status: 'stable',
  file: 'components/progress.tsx',
  purpose: 'Determinate (0–100 %) or indeterminate progress bar for uploads and background jobs.',
  use: ['Uploads, imports, and long-running tasks in notifications or windows.'],
  dontUse: ['Numeric input: use Slider.'],
  a11y: [
    'role="progressbar" with aria-label, aria-valuemin=0, aria-valuemax=100, and aria-valuenow when determinate.',
    'Indeterminate animation respects prefers-reduced-motion.',
  ],
  tokens: ['bg-muted', 'bg-primary'],
  decision: {
    choice: 'One shared Progress bar component across uploads and notifications.',
    why: 'Replaces duplicated inline progress bar markup in UploadManager and NotificationPanel.',
  },
  exports: ['ProgressProps', 'Progress'],
  examples: [
    {
      id: 'states',
      title: 'Determinate (0 %, 65 %, 100 %) and indeterminate',
      render: () => (
        <Row label="Progress states" className="max-w-md flex-col items-stretch gap-3">
          <div className="flex flex-col gap-1" {...sid('progress/0')}>
            <span className="text-meta text-muted-foreground">0 %</span>
            <Progress value={0} label="Starting upload" />
          </div>
          <div className="flex flex-col gap-1" {...sid('progress/65')}>
            <span className="text-meta text-muted-foreground">65 %</span>
            <Progress value={65} label="Uploading layer" />
          </div>
          <div className="flex flex-col gap-1" {...sid('progress/100')}>
            <span className="text-meta text-muted-foreground">100 %</span>
            <Progress value={100} label="Upload complete" />
          </div>
          <div className="flex flex-col gap-1" {...sid('progress/indeterminate')}>
            <span className="text-meta text-muted-foreground">Indeterminate</span>
            <Progress value={null} label="Importing source" />
          </div>
        </Row>
      ),
    },
  ],
});
