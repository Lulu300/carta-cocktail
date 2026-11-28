import { describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import {
  buildAvailability,
  buildCocktailIngredient,
  buildIngredient,
  buildPublicMenuCocktail,
} from '../../test/factories';
import type { CocktailIngredient } from '../../types';
import PublicCocktailItem from './PublicCocktailItem';

function ingredient(id: number, name: string): CocktailIngredient {
  return buildCocktailIngredient({ id, ingredient: buildIngredient({ id, name }) });
}

function CocktailPageProbe() {
  const location = useLocation();
  return <p>cocktail page, state: {JSON.stringify(location.state)}</p>;
}

function renderItem(
  item = buildPublicMenuCocktail({ id: 1, cocktail: { name: 'Mojito' } }),
  viewMode: 'grid' | 'list' = 'grid',
) {
  return render(
    <MemoryRouter initialEntries={['/menu/summer']}>
      <Routes>
        <Route
          path="/menu/summer"
          element={
            <PublicCocktailItem
              menuCocktail={item}
              menuSlug="summer"
              viewMode={viewMode}
              showAvailability={false}
            />
          }
        />
        <Route path="/menu/summer/cocktail/:id" element={<CocktailPageProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PublicCocktailItem', () => {
  it('shows four ingredients and sums up the others', () => {
    const names = ['Rum', 'Lime', 'Mint', 'Sugar', 'Soda', 'Ice'];
    renderItem(
      buildPublicMenuCocktail({
        id: 1,
        cocktail: { ingredients: names.map((name, index) => ingredient(index + 1, name)) },
      }),
    );

    expect(screen.getByText('Sugar')).toBeInTheDocument();
    expect(screen.queryByText('Soda')).not.toBeInTheDocument();
    expect(screen.getByText('2 more ingredients')).toHaveClass('sr-only');
    expect(screen.getByText('+2')).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows one badge per tag and none for a blank entry', () => {
    renderItem(buildPublicMenuCocktail({ id: 1, cocktail: { tags: 'rum, ,mint' } }));

    expect(screen.getAllByText(/^#/).map((badge) => badge.textContent)).toEqual(['#rum', '#mint']);
  });

  it('tells the cocktail page that the guest comes from the menu', async () => {
    const user = userEvent.setup();
    renderItem();

    await user.click(screen.getByRole('link', { name: /Mojito/ }));

    expect(screen.getByText('cocktail page, state: {"fromMenu":true}')).toBeInTheDocument();
  });

  it('greys out the photo of a cocktail switched on but out of stock and does not open it', async () => {
    const user = userEvent.setup();
    renderItem(
      buildPublicMenuCocktail({
        id: 1,
        cocktail: { isAvailable: true, available: false, imagePath: 'mojito.jpg' },
      }),
    );

    const link = screen.getByRole('link', { name: /Mojito/ });
    expect(link.querySelector('img')).toHaveClass('grayscale');

    await user.click(link);
    expect(screen.queryByText(/cocktail page/)).not.toBeInTheDocument();
  });

  it('keeps the text of an unavailable cocktail at full opacity, muted', () => {
    renderItem(
      buildPublicMenuCocktail({
        id: 1,
        cocktail: { isAvailable: true, available: false, description: 'Rum, lime and mint' },
      }),
    );

    const link = screen.getByRole('link', { name: /Mojito/ });
    expect(link).not.toHaveClass('opacity-50');
    expect(link).not.toHaveClass('grayscale');
    expect(screen.getByRole('heading', { name: 'Mojito' })).toHaveClass('text-fg-muted');
    expect(screen.getByText('Rum, lime and mint')).toHaveClass('text-fg-muted');
  });

  it('says that a cocktail is unavailable in an opaque pill over its photo', () => {
    renderItem(
      buildPublicMenuCocktail({ id: 1, cocktail: { isAvailable: true, available: false } }),
    );

    expect(screen.getByText('Currently unavailable')).toHaveClass(
      'absolute',
      'bg-canvas/90',
      'text-fg',
    );
  });

  it('puts the unavailable pill next to the name in a row, where the thumbnail is too small', () => {
    renderItem(
      buildPublicMenuCocktail({
        id: 1,
        cocktail: { isAvailable: true, available: false, imagePath: 'mojito.jpg' },
      }),
      'list',
    );

    const pill = screen.getByText('Currently unavailable');
    expect(pill).not.toHaveClass('absolute');
    expect(pill).toHaveClass('bg-danger/10');
    expect(pill.parentElement?.parentElement).toContainElement(
      screen.getByRole('heading', { name: 'Mojito' }),
    );
    expect(screen.getByRole('link', { name: /Mojito/ }).querySelector('img')).toHaveClass(
      'grayscale',
    );
  });

  it.each([
    [3, '3 servings', 'text-warning'],
    [999, '∞ servings', 'text-success'],
    [0, '0 servings', 'text-danger'],
  ])(
    'shows %i servings to a signed-in admin by the shared rule',
    (maxServings, text, toneClass) => {
      render(
        <MemoryRouter>
          <PublicCocktailItem
            menuCocktail={buildPublicMenuCocktail({ id: 1 })}
            menuSlug="summer"
            viewMode="grid"
            showAvailability
            availability={buildAvailability({ cocktailId: 1, maxServings })}
          />
        </MemoryRouter>,
      );

      expect(screen.getByText(text)).toHaveClass(toneClass);
    },
  );

  it('keeps an available cocktail in color', () => {
    renderItem(
      buildPublicMenuCocktail({
        id: 1,
        cocktail: { isAvailable: true, available: true, imagePath: 'mojito.jpg' },
      }),
    );

    const link = screen.getByRole('link', { name: /Mojito/ });
    expect(link.querySelector('img')).not.toHaveClass('grayscale');
    expect(screen.getByRole('heading', { name: 'Mojito' })).toHaveClass('text-fg');
    expect(link).not.toHaveAttribute('aria-disabled');
    expect(link).not.toHaveAttribute('tabindex');
    expect(screen.queryByText('Currently unavailable')).not.toBeInTheDocument();
  });

  it('takes an unavailable cocktail out of the tab order and announces it as disabled', () => {
    renderItem(
      buildPublicMenuCocktail({ id: 1, cocktail: { isAvailable: true, available: false } }),
    );

    const link = screen.getByRole('link', { name: /Mojito/ });
    expect(link).toHaveAttribute('aria-disabled', 'true');
    expect(link).toHaveAttribute('tabindex', '-1');
  });

  it('treats the photo as decoration: the heading already names the link', () => {
    renderItem(buildPublicMenuCocktail({ id: 1, cocktail: { imagePath: 'mojito.jpg' } }));
    expect(screen.getByRole('link', { name: /Mojito/ }).querySelector('img')).toHaveAttribute(
      'alt',
      '',
    );
  });

  it('loads the smallest copy of the photo that fills the card, lazily', () => {
    renderItem(buildPublicMenuCocktail({ id: 1, cocktail: { imagePath: 'mojito.webp' } }));
    const photo = screen.getByRole('link', { name: /Mojito/ }).querySelector('img');

    expect(photo).toHaveAttribute('src', '/uploads/mojito.webp');
    expect(photo).toHaveAttribute(
      'srcset',
      '/uploads/mojito-480.webp 480w, /uploads/mojito-960.webp 960w, /uploads/mojito.webp 1600w',
    );
    expect(photo).toHaveAttribute(
      'sizes',
      '(min-width: 88rem) 19.25rem, (min-width: 83rem) 22vw, (min-width: 61.5rem) 30vw, (min-width: 40.25rem) 45vw, 92vw',
    );
    expect(photo).toHaveAttribute('loading', 'lazy');
    expect(photo).toHaveAttribute('decoding', 'async');
  });

  it('shows a 4:3 photo in a card', () => {
    renderItem(buildPublicMenuCocktail({ id: 1, cocktail: { imagePath: 'mojito.webp' } }));
    const photo = screen.getByRole('link', { name: /Mojito/ }).querySelector('img');

    expect(photo?.parentElement).toHaveClass('aspect-[4/3]');
  });

  describe('list view', () => {
    const negroni = buildPublicMenuCocktail({
      id: 1,
      cocktail: {
        name: 'Negroni',
        imagePath: 'negroni.webp',
        tags: 'bitter,classic',
        ingredients: ['Gin', 'Campari', 'Vermouth', 'Orange', 'Ice'].map((name, index) =>
          ingredient(index + 1, name),
        ),
      },
    });

    it('lists every ingredient on one cut line, without tags', () => {
      renderItem(negroni, 'list');

      const line = screen.getByText('Gin · Campari · Vermouth · Orange · Ice');
      expect(line).toHaveClass('truncate');
      expect(screen.queryByText('+1')).not.toBeInTheDocument();
      expect(screen.queryByText(/^#/)).not.toBeInTheDocument();
    });

    it('shows the photo as an 88 px square thumbnail', () => {
      renderItem(negroni, 'list');
      const photo = screen.getByRole('link', { name: /Negroni/ }).querySelector('img');

      expect(photo).toHaveAttribute('sizes', '5.5rem');
      expect(photo?.parentElement).toHaveClass('size-22');
    });

    it('has no ingredient line for a cocktail without ingredients', () => {
      renderItem(buildPublicMenuCocktail({ id: 1, cocktail: { ingredients: [] } }), 'list');

      expect(screen.getByRole('link', { name: /Mojito/ }).querySelector('.truncate')).toBeNull();
    });
  });

  it('hides the placeholder emoji from screen readers', () => {
    renderItem(buildPublicMenuCocktail({ id: 1, cocktail: { imagePath: null } }));
    expect(screen.getByText('🍸')).toHaveAttribute('aria-hidden', 'true');
  });
});
