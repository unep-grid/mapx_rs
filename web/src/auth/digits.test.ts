// SPDX-License-Identifier: GPL-3.0-or-later
import { asciiDigits } from './digits';

describe('asciiDigits', () => {
  it('reads the digits of every interface numeral system, leading zeros kept', () => {
    expect(asciiDigits('012345')).toBe('012345');
    expect(asciiDigits('٠١٢٣٤٥')).toBe('012345'); // Arabic-Indic
    expect(asciiDigits('۰۱۲۳۴۵')).toBe('012345'); // Persian, Pashto
    expect(asciiDigits('০১২৩৪৫')).toBe('012345'); // Bengali
  });

  it('drops anything else', () => {
    expect(asciiDigits(' 01-23 a45\n')).toBe('012345');
  });
});
