import { describe, expect, it } from 'vitest';
import { buildAvailability } from '../test/factories';
import {
  buildMeasuredLine,
  FORMER_IN_STOCK,
  FORMER_OUT_OF_STOCK,
} from '../test/formerAvailabilities';
import { describeServings, hasUnlimitedServings, isLowServings } from './servings';

const measured = (maxServings: number) =>
  buildAvailability({ maxServings, ingredients: [buildMeasuredLine(maxServings)] });

describe('describeServings', () => {
  it.each([
    [0, 'danger'],
    [1, 'warning'],
    [3, 'warning'],
    [4, 'success'],
    [999, 'success'],
  ])('gives %i servings the %s tone', (maxServings, tone) => {
    expect(describeServings(measured(maxServings)).tone).toBe(tone);
  });

  it('shows the number of servings, with the count for the plural form', () => {
    expect(describeServings(measured(3))).toEqual({ tone: 'warning', count: 3, unlimited: false });
  });

  it.each([0, 998, 999, 1166])('keeps %i measured servings a number (C-78)', (maxServings) => {
    expect(describeServings(measured(maxServings))).toMatchObject({
      count: maxServings,
      unlimited: false,
    });
  });

  it('says "no stock limit" when the API flags it (U18)', () => {
    const unmeasured = buildAvailability({ maxServings: 999, unlimitedServings: true });
    expect(describeServings(unmeasured)).toEqual({ tone: 'success', count: 999, unlimited: true });
  });
});

describe('hasUnlimitedServings', () => {
  it.each([...FORMER_IN_STOCK, ...FORMER_OUT_OF_STOCK])(
    'reads the lines of a response from before the flag: $name, $unlimited',
    ({ availability, unlimited }) => {
      expect(availability).not.toHaveProperty('unlimitedServings');
      expect(hasUnlimitedServings(availability)).toBe(unlimited);
    },
  );

  it.each([...FORMER_IN_STOCK, ...FORMER_OUT_OF_STOCK])(
    'follows the explicit flag, true or false, whatever the lines: $name',
    ({ availability }) => {
      expect(hasUnlimitedServings({ ...availability, unlimitedServings: true })).toBe(true);
      expect(hasUnlimitedServings({ ...availability, unlimitedServings: false })).toBe(false);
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
