// SPDX-License-Identifier: GPL-3.0-or-later
import { contrastIssues, contrastPairs, contrastRatio, parseHex, relativeLuminance } from './contrast';
import { applyOverride, themeNames, themes } from './tokens';

describe('colour maths', () => {
  it('parses opaque hex colours', () => {
    expect(parseHex('#11b0f8')).toEqual([17, 176, 248]);
    expect(parseHex('#FFFFFF')).toEqual([255, 255, 255]);
  });

  it('rejects anything but #rrggbb', () => {
    for (const bad of ['#fff', '#ffffff80', 'ffffff', 'rgb(0 0 0)', '#gggggg']) {
      expect(() => parseHex(bad)).toThrow(/#rrggbb/);
    }
  });

  it('computes WCAG relative luminance', () => {
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 6);
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 6);
    // Reference values from the WCAG 2.2 sRGB formula.
    expect(relativeLuminance('#808080')).toBeCloseTo(0.2158605, 6);
    expect(relativeLuminance('#ff0000')).toBeCloseTo(0.2126, 6);
  });

  it('computes contrast ratios, order-independent', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 6);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 6);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.478, 2);
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#123456', '#123456')).toBe(1);
  });
});

describe('WCAG 2.2 AA contrast of the built-in themes', () => {
  it('checks text at 4.5:1 and interactive boundaries at 3:1', () => {
    const minima = new Set(contrastPairs.map((p) => p.min));
    expect(minima).toEqual(new Set([4.5, 3]));
    expect(contrastPairs.some((p) => p.fg === 'color.mutedForeground')).toBe(true);
    expect(contrastPairs.some((p) => p.fg === 'color.ring')).toBe(true);
    expect(contrastPairs.some((p) => p.fg === 'color.input')).toBe(true);
  });

  it.each(themeNames)('%s theme meets every pair', (name) => {
    expect(contrastIssues(themes[name])).toEqual([]);
  });
});

describe('project theme overrides', () => {
  it('merges an override without changing the base themes', () => {
    const merged = applyOverride(themes, { light: { color: { primary: '#005a8c' } } });
    expect(merged.light.color.primary).toBe('#005a8c');
    expect(merged.light.color.foreground).toBe(themes.light.color.foreground);
    expect(merged.dark).toBe(themes.dark);
    expect(themes.light.color.primary).toBe('#0b6fae');
    expect(contrastIssues(merged.light)).toEqual([]);
  });

  it('reports an override that breaks contrast', () => {
    const merged = applyOverride(themes, {
      dark: { color: { mutedForeground: '#555555' }, map: { label: '#303030' } },
    });
    const issues = contrastIssues(merged.dark);
    expect(issues.map((i) => `${i.fg} on ${i.bg}`)).toEqual(
      expect.arrayContaining(['color.mutedForeground on color.background', 'map.label on map.land']),
    );
    for (const issue of issues) expect(issue.ratio).toBeLessThan(issue.min);
  });

  it('reports a malformed colour as an issue instead of throwing', () => {
    const merged = applyOverride(themes, { light: { color: { foreground: 'red' as `#${string}` } } });
    expect(contrastIssues(merged.light).some((i) => i.fg === 'color.foreground')).toBe(true);
  });
});
