import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import i18n from '../../../i18n';
import { buildAvailability, buildIngredientAvailability } from '../../../test/factories';
import {
  buildFormerAvailability,
  buildMeasuredLine,
  FORMER_IN_STOCK,
  FORMER_OUT_OF_STOCK,
} from '../../../test/formerAvailabilities';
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
    [
      'for unlimited servings',
      availability({ maxServings: 999, unlimitedServings: true }),
      false,
      'No stock limit',
    ],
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
    [998, '998 servings', '998 doses'],
    [999, '999 servings', '999 doses'],
    [1166, '1166 servings', '1166 doses'],
  ])('shows %i measured servings as a number, in both languages (C-78)', async (...row) => {
    const [maxServings, english, french] = row;
    render(<AvailabilityBadge availability={availability({ maxServings })} loading={false} />);
    expect(screen.getByText(english)).toHaveClass('text-success');

    await act(() => i18n.changeLanguage('fr'));
    expect(screen.getByText(french)).toBeInTheDocument();
  });

  it('shows an unmeasured cocktail without stock limit in French too', async () => {
    await i18n.changeLanguage('fr');
    const unmeasured = availability({ maxServings: 999, unlimitedServings: true });
    render(<AvailabilityBadge availability={unmeasured} loading={false} />);
    expect(screen.getByText('Sans limite de stock')).toHaveClass('text-success');
  });

  it.each(FORMER_IN_STOCK)(
    'reads a response from before the flag, in both languages: $name',
    async ({ availability: former, en, fr }) => {
      render(<AvailabilityBadge availability={former} loading={false} />);
      expect(screen.getByText(en)).toHaveClass('text-success');

      await act(() => i18n.changeLanguage('fr'));
      expect(screen.getByText(fr)).toBeInTheDocument();
    },
  );

  it.each(FORMER_OUT_OF_STOCK)(
    'keeps a cocktail unavailable in a response from before the flag: $name',
    async ({ availability: former }) => {
      render(<AvailabilityBadge availability={former} loading={false} />);
      expect(screen.getByText('Unavailable')).toHaveClass('text-danger');

      await act(() => i18n.changeLanguage('fr'));
      expect(screen.getByText('Indisponible')).toBeInTheDocument();
    },
  );

  it.each([
    [false, '999 servings'],
    [true, 'No stock limit'],
  ])('follows an explicit flag (%s) whatever the lines', (unlimitedServings, text) => {
    // Lines that say the opposite of the flag
    const ingredients = unlimitedServings ? [buildMeasuredLine(999)] : availability().ingredients;
    const flagged = availability({ maxServings: 999, unlimitedServings, ingredients });
    render(<AvailabilityBadge availability={flagged} loading={false} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('shows a withdrawn cocktail as such, though nothing limits its stock', () => {
    const former = buildFormerAvailability({
      maxServings: 999,
      offered: false,
      availableToGuests: false,
    });
    render(<AvailabilityBadge availability={former} loading={false} />);
    expect(screen.getByText('Withdrawn by you')).toHaveClass('text-fg-muted');
    expect(screen.queryByText('No stock limit')).not.toBeInTheDocument();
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
