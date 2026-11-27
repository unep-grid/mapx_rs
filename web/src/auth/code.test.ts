// SPDX-License-Identifier: GPL-3.0-or-later
import { CODE_INPUT_LENGTH, formatCode } from './code';

describe('formatCode', () => {
  it('groups the code by three as it is typed or pasted', () => {
    expect(formatCode('G')).toBe('G');
    expect(formatCode('GBB2')).toBe('GBB-2');
    expect(formatCode('GBB-28E-KZ4-C18-KH0')).toBe('GBB-28E-KZ4-C18-KH0');
    expect(formatCode('GBB28EKZ4C18KH0')).toBe('GBB-28E-KZ4-C18-KH0');
    expect(formatCode('GBB-28E-KZ4-C18-KH0').length).toBe(CODE_INPUT_LENGTH);
  });

  it('folds case and look-alikes, and drops separators and other signs', () => {
    expect(formatCode(' gbb 28e kz4 cl8 kho ')).toBe('GBB-28E-KZ4-C18-KH0');
    expect(formatCode('gbb_28e.kz4/ci8 khO\n')).toBe('GBB-28E-KZ4-C18-KH0');
  });

  it('reads the digits of every interface numeral system', () => {
    expect(formatCode('٠١٢')).toBe('012'); // Arabic-Indic
    expect(formatCode('۰۱۲')).toBe('012'); // Persian, Pashto
    expect(formatCode('০১২')).toBe('012'); // Bengali
  });

  it('stops at fifteen symbols', () => {
    expect(formatCode('GBB28EKZ4C18KH0XYZ')).toBe('GBB-28E-KZ4-C18-KH0');
  });
});
