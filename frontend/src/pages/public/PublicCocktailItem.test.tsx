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

function renderItem(item = buildPublicMenuCocktail({ id: 1, cocktail: { name: 'Mojito' } })) {
  return render(
    <MemoryRouter initialEntries={['/menu/summer']}>
      <Routes>
        <Route
          path="/menu/summer"
          element={
            <PublicCocktailItem
              menuCocktail={item}
              menuSlug="summer"
              viewMode="grid"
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
    expect(photo).toHaveAttribute('sizes', expect.stringContaining('calc(100vw - 2rem)'));
    expect(photo).toHaveAttribute('loading', 'lazy');
    expect(photo).toHaveAttribute('decoding', 'async');
  });

  it('hides the placeholder emoji from screen readers', () => {
    renderItem(buildPublicMenuCocktail({ id: 1, cocktail: { imagePath: null } }));
    expect(screen.getByText('🍸')).toHaveAttribute('aria-hidden', 'true');
  });
});
