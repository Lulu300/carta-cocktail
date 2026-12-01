import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { buildAvailability, buildIngredientAvailability } from '../../../test/factories';
import AvailabilityBadge from './AvailabilityBadge';

const availability = buildAvailability;
const outOfStock = buildIngredientAvailability({ missingReason: 'emptyBottles' });

describe('AvailabilityBadge', () => {
  it.each([
    ['while loading', availability(), true, '...'],
    ['without availability', undefined, false, '...'],
    [
      'for an unavailable cocktail',
      availability({ isAvailable: false, maxServings: 0, ingredients: [outOfStock] }),
      false,
      'Unavailable',
    ],
    ['for a single serving', availability({ maxServings: 1 }), false, '1 serving'],
    ['for unlimited servings', availability({ maxServings: 999 }), false, 'No stock limit'],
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

  it('shows a cocktail switched off as withdrawn, neutral, whatever its servings (U17)', () => {
    render(
      <AvailabilityBadge
        availability={availability({ maxServings: 14, offered: false, availableToGuests: false })}
        loading={false}
      />,
    );

    expect(screen.queryByText('14 servings')).not.toBeInTheDocument();
    expect(screen.getByText('Withdrawn by you')).toHaveClass('text-fg-muted');
  });

  it('shows an empty recipe as such, neutral, rather than unlimited servings (U18)', () => {
    render(
      <AvailabilityBadge
        availability={availability({ isAvailable: false, maxServings: 0, ingredients: [] })}
        loading={false}
      />,
    );

    expect(screen.getByText('Empty recipe')).toHaveClass('text-fg-muted');
  });

  it.each([
    ['the servings', availability({ maxServings: 2 }), false, '2 servings'],
    [
      'an unavailable cocktail',
      availability({ isAvailable: false, maxServings: 0, ingredients: [outOfStock] }),
      false,
      'Unavailable',
    ],
    ['a withdrawn cocktail', availability({ offered: false }), false, 'Withdrawn by you'],
    ['the loading state', availability(), true, '...'],
  ])('shows %s as an opaque pill over a photo', (_case, value, loading, text) => {
    render(<AvailabilityBadge availability={value} loading={loading} onMedia />);
    expect(screen.getByText(text)).toHaveClass('bg-canvas/90', 'text-fg');
  });
});
