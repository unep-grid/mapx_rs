// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

export default defineEntry({
  id: 'typography',
  name: 'Typography',
  group: 'Foundations',
  status: 'stable',
  file: 'index.css',
  board: '02',
  purpose: 'Noto Sans in one weight; hierarchy from size, case and the faded colour only.',
  use: [
    'text-title: window and panel titles. text-body: content and labels in lists.',
    'text-small: secondary text, labels of form fields. text-meta: version, counts, code labels.',
    'text-control: buttons. text-attribution: map attribution.',
  ],
  dontUse: [
    'Bold or other weights: hierarchy comes from size and colour (board 02).',
    'Arbitrary sizes (text-[17px]): only the scale.',
  ],
  a11y: [
    'Self-hosted Noto faces per script (unicode-range): every UI language renders.',
    'Faded text is below AA (deferred, docs/design.md).',
  ],
  tokens: [
    'text-title 18.77',
    'text-body 14.44',
    'text-control 14',
    'text-small 13',
    'text-attribution 12',
    'text-meta 11.7',
    'muted-foreground (faded)',
  ],
  decision: {
    choice: 'One family, one weight, six measured sizes.',
    why: 'Measured from the live legacy app (board 02).',
  },
  exports: [],
  examples: [
    {
      id: 'scale',
      title: 'The scale',
      render: () => (
        // #region scale
        <Row label="Size, case and faded colour" className="flex-col items-start gap-2">
          <p className="text-title uppercase" {...sid('type/title')}>
            Home
          </p>
          <p className="text-body" {...sid('type/body')}>
            The World Database on Protected Areas — body 14.44 / 20.6
          </p>
          <p className="text-control" {...sid('type/control')}>
            Toggle dark theme — control 14 / 20
          </p>
          <p className="text-small" {...sid('type/small')}>
            The biodiversity hotspots are regions… — small 13 / 18.6
          </p>
          <p className="text-attribution" {...sid('type/attribution')}>
            © UNEP/GRID MapX | © OpenStreetMap contributors — attribution 12 / 20
          </p>
          <p className="text-meta" {...sid('type/meta')}>
            Version 1.14.3 — meta 11.7 / 16.7
          </p>
          <p className="text-small text-muted-foreground" {...sid('type/faded')}>
            Filter views within current project… — faded text
          </p>
          <a className="text-small text-primary" href="#typography" {...sid('type/link')}>
            Version 1.14.3 — link
          </a>
          <p className="flex flex-wrap gap-4 text-body" {...sid('type/scripts')}>
            <span lang="en">Protected areas</span>
            <span lang="ru">Охраняемые территории</span>
            <span lang="zh">保护区</span>
            <span lang="ar" dir="rtl">
              المناطق المحمية
            </span>
            <span lang="bn">সংরক্ষিত এলাকা</span>
            <span lang="hy">Պահպանվող տարածքներ</span>
          </p>
        </Row>
        // #endregion
      ),
    },
  ],
});
