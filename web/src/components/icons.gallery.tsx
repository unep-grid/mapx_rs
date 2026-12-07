// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import {
  badgeIcons,
  catalogIcons,
  controlIcons,
  filterIcons,
  noteIcons,
  panelIcons,
  playbackIcons,
  projectIcons,
  sourceIcons,
  toolIcons,
  uploadIcons,
  viewActionIcons,
} from '@/components/icons';

const SETS = {
  controlIcons,
  panelIcons,
  viewActionIcons,
  badgeIcons,
  toolIcons,
  projectIcons,
  filterIcons,
  catalogIcons,
  uploadIcons,
  noteIcons,
  playbackIcons,
  sourceIcons,
};

export default defineEntry({
  id: 'icons',
  name: 'Icons',
  group: 'Foundations',
  status: 'stable',
  file: 'components/icons.ts',
  board: '03',
  purpose: 'lucide icons, named by their MapX role in components/icons.ts.',
  use: [
    'Import the role (controlIcons.zoomIn, viewActionIcons.table), never a lucide name in a feature.',
  ],
  dontUse: [
    'Another icon set or an inline SVG in a feature.',
    'An icon without a name next to it or an aria-label.',
  ],
  a11y: ['Icons are decorative (aria-hidden); the button or text around them carries the name.'],
  tokens: ['currentColor'],
  decision: {
    choice: 'One icon map by role.',
    why: 'Board 03: the same meaning keeps the same icon everywhere.',
  },
  exports: [
    'LucideIcon',
    'controlIcons',
    'uploadIcons',
    'noteIcons',
    'playbackIcons',
    'badgeIcons',
    'projectIcons',
    'filterIcons',
    'panelIcons',
    'toolIcons',
    'catalogIcons',
    'viewActionIcons',
    'sourceIcons',
  ],
  examples: [
    {
      id: 'sets',
      title: 'Every icon, by role',
      render: () => (
        // #region sets
        <div className="flex flex-col gap-4">
          {Object.entries(SETS).map(([set, icons]) => (
            <section key={set} className="flex flex-col gap-1.5">
              <h4 className="font-mono text-meta text-muted-foreground">{set}</h4>
              <ul className="flex flex-wrap gap-x-4 gap-y-2">
                {Object.entries(icons).map(([name, Icon]) => (
                  <li key={name} className="flex items-center gap-1.5 text-meta">
                    <Icon aria-hidden="true" className="size-4" />
                    {name}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        // #endregion
      ),
    },
  ],
});
