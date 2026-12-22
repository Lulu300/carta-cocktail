import { describe, it, expect } from 'vitest';
import { missingBottles, suggestedBottles } from './missingBottles';

describe('suggestedBottles', () => {
  it.each([
    // desired, stock left, missing, suggested
    [3, 100, 2, 2],
    [1, 20, 0.8, 1],
    [1, 99, 0.1, 1],
    [3, 115, 1.9, 2],
    [3, 99, 2.1, 3],
    [2, 0, 2, 2],
  ])(
    'with a desired stock of %i and %i%% left, turns %d missing into %i to buy',
    (desiredStock, totalPercent, missing, suggested) => {
      expect(missingBottles(desiredStock, totalPercent)).toBe(missing);
      expect(suggestedBottles(desiredStock, totalPercent)).toBe(suggested);
    },
  );
});
