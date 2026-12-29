import { describe, expect, it } from 'vitest';
import { foldSearchText } from './foldSearchText';

describe('foldSearchText', () => {
  it('folds accents on letters, including decomposed and stacked marks', () => {
    expect(foldSearchText('CRÈME Cre\u0300me e\u0301\u0302')).toBe('creme creme e');
  });

  it.each(['^', '`', '´', '\u0301', '-', '.'])('preserves the literal sign %s', (sign) => {
    expect(foldSearchText(sign)).toBe(sign);
    expect(foldSearchText('A ' + sign + 'B')).toBe('a ' + sign + 'b');
  });

  it('distinguishes A^B from AB', () => {
    expect(foldSearchText('A^B')).toBe('a^b');
    expect(foldSearchText('AB')).toBe('ab');
  });
});
