import { describe, expect, it } from 'vitest';
import { buildAvailability } from '../../../test/factories';
import { FORMER_IN_STOCK, FORMER_OUT_OF_STOCK } from '../../../test/formerAvailabilities';
import {
  availabilityStatus,
  matchesAvailabilityFilter,
  servingsRank,
  stockSourcePath,
} from './availabilityStatus';

const available = buildAvailability({ maxServings: 14 });
const lowStock = buildAvailability({ maxServings: 2 });
const unavailable = buildAvailability({ isAvailable: false, maxServings: 0 });
const emptyRecipe = buildAvailability({ isAvailable: false, maxServings: 0, ingredients: [] });
const withdrawn = buildAvailability({ maxServings: 14, offered: false, availableToGuests: false });

describe('availabilityStatus', () => {
  it.each([
    ['available', available],
    ['lowStock', lowStock],
    ['unavailable', unavailable],
    ['emptyRecipe', emptyRecipe],
    ['withdrawn', withdrawn],
  ] as const)('reads %s', (status, availability) => {
    expect(availabilityStatus(availability)).toBe(status);
  });

  it('puts the switch before the stock: a withdrawn cocktail out of stock is withdrawn', () => {
    expect(availabilityStatus({ ...unavailable, offered: false })).toBe('withdrawn');
  });

  it('puts an empty recipe before the switch', () => {
    expect(availabilityStatus({ ...emptyRecipe, offered: false })).toBe('emptyRecipe');
  });
});

describe('matchesAvailabilityFilter', () => {
  it('keeps every cocktail under "all", even without availability', () => {
    expect(matchesAvailabilityFilter(undefined, 'all')).toBe(true);
  });

  it('keeps no cocktail whose availability is unknown under another filter', () => {
    expect(matchesAvailabilityFilter(undefined, 'available')).toBe(false);
  });

  it('counts an empty recipe among the cocktails that cannot be made', () => {
    expect(matchesAvailabilityFilter(emptyRecipe, 'unavailable')).toBe(true);
    expect(matchesAvailabilityFilter(unavailable, 'unavailable')).toBe(true);
    expect(matchesAvailabilityFilter(available, 'unavailable')).toBe(false);
  });

  it('keeps the low stock apart from the cocktails that can be made', () => {
    expect(matchesAvailabilityFilter(lowStock, 'lowStock')).toBe(true);
    expect(matchesAvailabilityFilter(lowStock, 'available')).toBe(false);
  });
});

describe('servingsRank', () => {
  it('ranks by servings, a withdrawn or unknown cocktail below the ones out of stock', () => {
    expect(servingsRank(available)).toBe(14);
    expect(servingsRank(emptyRecipe)).toBe(0);
    expect(servingsRank(withdrawn)).toBe(-1);
    expect(servingsRank(undefined)).toBe(-1);
  });

  it.each([...FORMER_IN_STOCK, ...FORMER_OUT_OF_STOCK])(
    'ranks a response from before the flag by its lines: $name',
    ({ availability, unlimited }) => {
      const rank = unlimited ? Number.MAX_SAFE_INTEGER : availability.maxServings;
      expect(servingsRank(availability)).toBe(rank);
      expect(servingsRank({ ...availability, offered: false })).toBe(-1);
    },
  );

  it('puts a cocktail without stock limit above any measured number (C-78)', () => {
    const unmeasured = servingsRank(
      buildAvailability({ maxServings: 999, unlimitedServings: true }),
    );
    expect(servingsRank(buildAvailability({ maxServings: 999 }))).toBe(999);
    expect(servingsRank(buildAvailability({ maxServings: 1166 }))).toBe(1166);
    expect(unmeasured).toBeGreaterThan(1166);
    expect(servingsRank({ ...withdrawn, maxServings: 999, unlimitedServings: true })).toBe(-1);
    // The sort subtracts the ranks: two equal ones must fall back to the name
    expect(unmeasured - unmeasured).toBe(0);
  });
});

describe('stockSourcePath', () => {
  it.each([
    ['BOTTLE', '/admin/bottles?edit=4'],
    ['CATEGORY', '/admin/bottles?newInCategory=4'],
    ['INGREDIENT', '/admin/ingredients'],
  ] as const)('sends a %s line to %s', (sourceType, path) => {
    expect(stockSourcePath(sourceType, 4)).toBe(path);
  });
});
