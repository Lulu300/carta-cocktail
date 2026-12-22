import { describe, expect, it } from 'vitest';
import { describeServings, isLowServings } from './servings';

describe('describeServings', () => {
  it.each([
    [0, 'danger'],
    [1, 'warning'],
    [3, 'warning'],
    [4, 'success'],
    [999, 'success'],
  ])('gives %i servings the %s tone', (maxServings, tone) => {
    expect(describeServings(maxServings).tone).toBe(tone);
  });

  it('shows the number of servings, with the count for the plural form', () => {
    expect(describeServings(3)).toEqual({ tone: 'warning', count: 3, unlimited: false });
  });

  it.each([0, 998, 999, 1166])('keeps %i measured servings a number (C-78)', (maxServings) => {
    expect(describeServings(maxServings, false)).toMatchObject({
      count: maxServings,
      unlimited: false,
    });
  });

  it('says "no stock limit" when the API flags it (U18)', () => {
    expect(describeServings(999, true)).toEqual({ tone: 'success', count: 999, unlimited: true });
  });

  it.each([
    [0, false],
    [998, false],
    [999, true],
    [1166, false],
  ])(
    'reads %i servings of a response from before the flag, unlimited: %s',
    (servings, unlimited) => {
      expect(describeServings(servings).unlimited).toBe(unlimited);
      expect(describeServings(servings, undefined).unlimited).toBe(unlimited);
    },
  );
});

describe('isLowServings', () => {
  it.each([
    [0, false],
    [1, true],
    [3, true],
    [4, false],
  ])('%i servings: %s', (maxServings, low) => {
    expect(isLowServings(maxServings)).toBe(low);
  });
});
