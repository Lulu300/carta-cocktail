import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { CocktailAvailability } from '../../../types';
import AvailabilityBadge from './AvailabilityBadge';

function availability(overrides: Partial<CocktailAvailability>): CocktailAvailability {
  return {
    cocktailId: 1,
    isAvailable: true,
    maxServings: 5,
    ingredients: [],
    lowStock: [],
    ...overrides,
  };
}

describe('AvailabilityBadge', () => {
  it.each([
    ['while loading', availability({}), true, '...'],
    ['without availability', undefined, false, '...'],
    [
      'for an unavailable cocktail',
      availability({ isAvailable: false, maxServings: 0 }),
      false,
      'Unavailable',
    ],
    ['for a single serving', availability({ maxServings: 1 }), false, '1 serving'],
    ['for unlimited servings', availability({ maxServings: 999 }), false, '∞ servings'],
  ])('shows the right text %s', (_case, value, loading, text) => {
    render(<AvailabilityBadge availability={value} loading={loading} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each([
    [3, '3 servings', 'text-warning'],
    [4, '4 servings', 'text-success'],
  ])('colors %i servings by the shared rule', (maxServings, text, toneClass) => {
    render(<AvailabilityBadge availability={availability({ maxServings })} loading={false} />);
    expect(screen.getByText(text)).toHaveClass(toneClass);
  });

  it.each([
    ['the servings', availability({ maxServings: 2 }), false, '2 servings'],
    [
      'an unavailable cocktail',
      availability({ isAvailable: false, maxServings: 0 }),
      false,
      'Unavailable',
    ],
    ['the loading state', availability({}), true, '...'],
  ])('shows %s as an opaque pill over a photo', (_case, value, loading, text) => {
    render(<AvailabilityBadge availability={value} loading={loading} onMedia />);
    expect(screen.getByText(text)).toHaveClass('bg-canvas/90', 'text-fg');
  });
});
