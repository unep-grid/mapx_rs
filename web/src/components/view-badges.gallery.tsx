// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

import { type ViewBadge, ViewBadgeIcon, ViewBadges } from './view-badge';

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
  group: 'Badges',
  status: 'stable',
  file: 'components/view-badge.tsx',
  purpose:
    'Standalone status icons of a view: public, shared, temporary, local, metadata, issue, editable, restricted, stats.',
  use: [
    'Standalone (`ViewBadgeIcon`) or in a view title row (`ViewBadges`); an actionable badge renders as a button.',
  ],
  dontUse: [
    'Text tags or counts: use Badge.',
    'Decoration: every badge states a fact about the view.',
  ],
  variants: ALL.map((b) => ({ name: b, when: LABELS[b] })),
  a11y: [
    'Each badge has a translated label (`sr-only` + `title`); actionable badges are real buttons.',
  ],
  tokens: ['success', 'warning', 'primary', 'destructive', 'view-rt, view-gj, view-cc, view-sm'],
  decision: {
    choice:
      'View badges are standalone entities (`components/view-badge.tsx`), muted at rest in a row and full colour on hover or focus.',
    why: 'Badges are reused across view items, catalog cards, and metadata headers; they belong in their own module, not buried inside view-item.',
  },
  exports: [
    'ViewBadge',
    'VIEW_BADGE_COLOR',
    'ViewBadgeIconProps',
    'ViewBadgeIcon',
    'ViewBadgesProps',
    'ViewBadges',
  ],
  examples: [
    {
      id: 'all',
      title: 'Every standalone badge, in colour',
      render: () => (
        <ul className="grid gap-2 sm:grid-cols-3">
          {ALL.map((b) => (
            <li key={b} className="flex items-center gap-2 text-small">
              <ViewBadgeIcon badge={b} label={LABELS[b]} />
              <span className="font-mono">{b}</span>
              <span className="text-muted-foreground">{LABELS[b]}</span>
            </li>
          ))}
        </ul>
      ),
    },
    {
      id: 'row',
      title: 'Badge row: muted at rest, hovered (full colour), and actionable button badge',
      render: () => (
        <Row label="Muted at rest vs hovered vs unmuted with action">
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
          <span {...sid('view-badges/action')}>
            <ViewBadges
              muted={false}
              badges={['public', 'issue', 'editable']}
              labels={LABELS}
              onBadge={{ issue: () => {} }}
            />
          </span>
        </Row>
      ),
    },
  ],
});
