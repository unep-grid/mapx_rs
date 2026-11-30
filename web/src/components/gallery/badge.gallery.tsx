// SPDX-License-Identifier: GPL-3.0-or-later
import { Check } from 'lucide-react';

import { defineEntry } from '@/gallery/entry';
import { forced, Row, sid } from '@/gallery/parts';

import { Badge } from '../ui/badge';

export default defineEntry({
  id: 'badge',
  name: 'Badge',
  group: 'Feedback',
  status: 'stable',
  file: 'components/ui/badge.tsx',
  purpose: 'A small tag with a state or a count: Draft, Public, Deprecated.',
  use: ['A status next to a title; a count; a link tag.'],
  dontUse: [
    'View states in the view card: the view item badges (icons).',
    'Why a tool is unavailable: the List button reason.',
  ],
  variants: [
    { name: 'default', when: 'Neutral state.' },
    { name: 'secondary', when: 'Quiet state.' },
    { name: 'destructive', when: 'A state that needs attention.' },
    { name: 'outline', when: 'A link tag.' },
  ],
  a11y: ['Text, read as part of its context; a link badge is a real link (asChild).'],
  tokens: ['border-faded', 'secondary', 'destructive'],
  decision: {
    choice: 'Badges carry text, never only a colour.',
    why: 'Colour alone fails in forced colours and for colour-blind users.',
  },
  exports: ['badgeVariants', 'BadgeProps', 'Badge'],
  examples: [
    {
      id: 'variants',
      title: 'Variants, with icon, as a link',
      render: () => (
        // #region variants
        <Row label="Variants, with icon, as a link (rest, hover, focus)">
          {(['default', 'secondary', 'destructive', 'outline'] as const).map((variant) => (
            <Badge key={variant} variant={variant} {...sid(`badge/${variant}`)}>
              {variant}
            </Badge>
          ))}
          <Badge variant="secondary" {...sid('badge/with-icon')}>
            <Check aria-hidden="true" />
            Verified
          </Badge>
          <Badge asChild variant="outline">
            <a href="#badge" {...sid('badge/link')}>
              Link badge
            </a>
          </Badge>
          <Badge asChild variant="outline">
            <a href="#badge" {...forced('hover')} {...sid('badge/link-hover')}>
              Link hover
            </a>
          </Badge>
          <Badge asChild variant="outline">
            <a href="#badge" {...forced('focus-visible')} {...sid('badge/link-focus')}>
              Link focus
            </a>
          </Badge>
        </Row>
        // #endregion
      ),
    },
  ],
});
