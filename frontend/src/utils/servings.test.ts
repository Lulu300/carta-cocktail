import { describe, expect, it } from 'vitest';
import { describeServings } from './servings';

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
    expect(describeServings(3)).toEqual({ tone: 'warning', count: 3, servings: '3' });
  });

  it('shows ∞ from the cap the backend sets for unlimited ingredients', () => {
    expect(describeServings(998).servings).toBe('998');
    expect(describeServings(999)).toEqual({ tone: 'success', count: 999, servings: '∞' });
  });
});
