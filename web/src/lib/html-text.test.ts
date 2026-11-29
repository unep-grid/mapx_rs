// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { htmlToText } from './html-text';

describe('htmlToText', () => {
  it('keeps the text and the line breaks of legacy HTML', () => {
    expect(
      htmlToText('Regional reports.<br><b>A subset</b> (<a href="https://x.org">here</a>).'),
    ).toBe('Regional reports.\nA subset (here).');
    expect(htmlToText('<p>One</p><p>Two &amp; three</p>')).toBe('One\nTwo & three');
  });

  it('never keeps markup or script text, and leaves plain text alone', () => {
    expect(htmlToText('<img src=x onerror="alert(1)">a<script>alert(2)</script>')).toBe('a');
    expect(htmlToText('a < b')).toBe('a < b');
    expect(htmlToText('plain')).toBe('plain');
  });
});
