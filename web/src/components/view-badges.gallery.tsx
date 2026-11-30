// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

import { badgeIcons } from './icons';
import { type ViewBadge, ViewBadges } from './view-item';

const LABELS: Record<ViewBadge, string> = {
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
const ALL = Object.keys(LABELS) as ViewBadge[];

export default defineEntry({
  id: 'view-badges',
  name: 'View badges',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/view-item.tsx',
  board: '03, 04',
  purpose:
    'The small status icons of a view, after its title: public, shared, metadata, issue, editable, restricted, stats…',
  use: [
    'The view item title row, in this order of meaning; a badge with an action (metadata issues) is a button.',
  ],
  dontUse: [
    'A status in text elsewhere: use Badge.',
    'Decoration: every badge says a fact about the view.',
  ],
  variants: ALL.map((b) => ({ name: b, when: LABELS[b] })),
  anatomy: [
    { part: 'icon', role: 'lucide, by role (badgeIcons in components/icons.ts), 14 px.' },
    {
      part: 'colour',
      role: 'By meaning (success, warning, link, destructive, view type colours).',
    },
    {
      part: 'row',
      role: 'Muted (40 % opacity, desaturated) until the item is hovered or focused.',
    },
  ],
  a11y: [
    'Each badge is named (labels, translated); the row can describe its item (id).',
    'A badge with an action is a button with its name as title.',
  ],
  tokens: ['success', 'warning', 'link', 'destructive', 'view-rt, view-gj, view-cc, view-sm'],
  decision: {
    choice: 'Badges are icons with names, muted at rest, in colour on hover: one row, one order.',
    why: 'Legacy view cards showed the same icons (board 04); muted at rest, they do not compete with the title.',
  },
  exports: ['ViewBadge', 'ViewBadgesProps', 'ViewBadges'],
  examples: [
    {
      id: 'all',
      title: 'Every badge, with its name',
      render: () => (
        // #region all
        <ul className="grid gap-2 sm:grid-cols-3">
          {ALL.map((b) => {
            const Icon = badgeIcons[b];
            return (
              <li key={b} className="flex items-center gap-2 text-small">
                <Icon aria-hidden="true" className="size-4" />
                <span className="font-mono">{b}</span>
                <span className="text-muted-foreground">{LABELS[b]}</span>
              </li>
            );
          })}
        </ul>
        // #endregion
      ),
    },
    {
      id: 'row',
      title: 'A row, at rest and in a hovered item',
      render: () => (
        // #region row
        <Row label="At rest (muted), hovered (in colour)">
          <span {...sid('view-badges/rest')}>
            <ViewBadges
              badges={['public', 'issue', 'restricted', 'metadata', 'stats']}
              labels={LABELS}
            />
          </span>
          <span className="group/view" data-force-state="hover" {...sid('view-badges/hover')}>
            <ViewBadges
              badges={['public', 'issue', 'restricted', 'metadata', 'stats']}
              labels={LABELS}
            />
          </span>
        </Row>
        // #endregion
      ),
    },
  ],
});
