import { describe, expect, it } from 'vitest';
import { qk } from './keys';
import { availabilityKey, publicGuestQueryForPath, publicQk } from './publicKeys';

describe('public query keys', () => {
  it('shares the same arrays and factories with the full key set', () => {
    expect(qk.publicMenus).toBe(publicQk.publicMenus);
    expect(qk.publicUnits).toBe(publicQk.publicUnits);
    expect(qk.publicMenu).toBe(publicQk.publicMenu);
    expect(qk.publicCocktail).toBe(publicQk.publicCocktail);
  });

  it.each(['guest', 'admin'] as const)('keeps menu and cocktail details scoped to %s', (viewer) => {
    expect(publicQk.publicMenu('summer', viewer)).toEqual(['public', 'menu', 'summer', viewer]);
    expect(publicQk.publicCocktail(7, viewer)).toEqual(['public', 'cocktail', 7, viewer]);
  });

  it('refreshes shared lists and only the guest variants of details', () => {
    expect(publicQk.publicMenus).toEqual(['public', 'menus']);
    expect(publicQk.publicUnits).toEqual(['public', 'units']);
    expect(publicGuestQueryForPath('/api/public/menus')?.queryKey).toBe(publicQk.publicMenus);
    expect(publicGuestQueryForPath('/api/public/units')?.queryKey).toBe(publicQk.publicUnits);
    expect(publicGuestQueryForPath('/api/public/menus/summer')?.queryKey).toEqual(
      publicQk.publicMenu('summer', 'guest'),
    );
    expect(publicGuestQueryForPath('/api/public/cocktails/7')?.queryKey).toEqual(
      publicQk.publicCocktail(7, 'guest'),
    );
  });

  it('shares the stock key with admin invalidations but never refreshes it as a guest', () => {
    expect(availabilityKey).toEqual(['availability']);
    expect(qk.availability).toBe(availabilityKey);
    expect(publicGuestQueryForPath('/api/availability/cocktails')).toBeNull();
  });

  it('keeps admin detail and exclusion keys under their original prefixes', () => {
    expect(qk.menu(3)).toEqual(['menus', 3]);
    expect(qk.menuExclusions(3)).toEqual(['menus', 3, 'exclusions']);
    expect(qk.cocktail(7)).toEqual(['cocktails', 7]);
    expect(qk.apiTokens(2)).toEqual(['apiTokens', 2]);
  });
});
