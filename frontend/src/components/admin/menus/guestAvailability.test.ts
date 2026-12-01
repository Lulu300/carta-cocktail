import { describe, it, expect } from 'vitest';
import { buildAvailability, buildMenuCocktail } from '../../../test/factories';
import { countUnavailableToGuests } from './guestAvailability';

describe('countUnavailableToGuests', () => {
  const available = buildMenuCocktail({ cocktail: { id: 1 } });
  const unavailable = buildMenuCocktail({ cocktail: { id: 2 } });
  const hiddenUnavailable = buildMenuCocktail({ cocktail: { id: 3 }, isHidden: true });
  const availabilities = {
    1: buildAvailability({ cocktailId: 1 }),
    2: buildAvailability({ cocktailId: 2, availableToGuests: false }),
    3: buildAvailability({ cocktailId: 3, availableToGuests: false }),
  };

  it('counts the shown cocktails that guests cannot order, not the hidden ones', () => {
    expect(
      countUnavailableToGuests([available, unavailable, hiddenUnavailable], availabilities),
    ).toBe(1);
  });

  it('counts none while the availability loads, or for a cocktail it does not know yet', () => {
    expect(countUnavailableToGuests([unavailable], undefined)).toBe(0);
    expect(countUnavailableToGuests([buildMenuCocktail({ cocktail: { id: 9 } })], {})).toBe(0);
  });
});
