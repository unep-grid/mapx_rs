// SPDX-License-Identifier: GPL-3.0-or-later
// Automated accessibility check for unit tests (axe-core in jsdom).
import axe from 'axe-core';

/** WCAG 2.x A and AA rules, the same tags as the end-to-end check. */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * axe violations under `root` (default: the whole document, so portalled
 * popovers and dialogs are included), as `rule: selector` lines.
 * `color-contrast` is off: jsdom does not compute styles. It runs in the
 * browser (web/e2e/gallery.spec.ts) and on the tokens (theme/contrast.ts).
 */
export async function axeViolations(root: Element = document.body): Promise<string[]> {
  const result = await axe.run(root, {
    runOnly: { type: 'tag', values: WCAG_TAGS },
    rules: { 'color-contrast': { enabled: false } },
    resultTypes: ['violations'],
  });
  return result.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
}
