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

  it('says "no stock limit" from the cap the backend sets for unlimited ingredients (U18)', () => {
    expect(describeServings(998).unlimited).toBe(false);
    expect(describeServings(999)).toEqual({ tone: 'success', count: 999, unlimited: true });
  });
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
