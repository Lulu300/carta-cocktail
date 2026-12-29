import { describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import i18n from '../../i18n';
import { readBraceBlock, readIndexStylesheet } from '../../test/cssBlock';
import {
  buildAvailability,
  buildCocktailIngredient,
  buildIngredient,
  buildPublicMenuCocktail,
} from '../../test/factories';
import {
  buildMeasuredLine,
  FORMER_IN_STOCK,
  FORMER_OUT_OF_STOCK,
} from '../../test/formerAvailabilities';
import type { CocktailIngredient } from '../../types';
import PublicCocktailItem from './PublicCocktailItem';

const cardCss = readBraceBlock(readIndexStylesheet(), '@utility cocktail-card {');
const listCss = readBraceBlock(cardCss, '&.in-list {');
const gridCss = readBraceBlock(cardCss, '&:not(.in-list) {');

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
  it.each(['list', 'grid'] as const)('lets an unbroken cocktail name wrap in %s view', (view) => {
    const name = 'Negroni'.padEnd(63, 'a');
    renderItem(buildPublicMenuCocktail({ id: 1, cocktail: { name } }), view);

    expect(screen.getByRole('heading', { name })).toHaveClass('wrap-anywhere');
  });

  it('writes the ingredients on one line of text, cut with an ellipsis, instead of pills', () => {
    const names = ['Rum', 'Lime', 'Mint', 'Sugar', 'Soda', 'Ice'];
    renderItem(
      buildPublicMenuCocktail({
        id: 1,
        cocktail: { ingredients: names.map((name, index) => ingredient(index + 1, name)) },
      }),
    );

    const line = screen.getByText('Rum · Lime · Mint · Sugar · Soda · Ice');
    expect(line).toHaveClass('truncate', 'text-fg-soft');
    expect(line.className).not.toMatch(/\bbg-|rounded/);
  });

  it('leaves the tags to the recipe: a card stays name, description and ingredients', () => {
    renderItem(buildPublicMenuCocktail({ id: 1, cocktail: { tags: 'smoky,zesty' } }));

    expect(screen.queryByText(/smoky|zesty/)).not.toBeInTheDocument();
  });

  it('draws a card in the Comptoir style: framed photo, Cormorant name, one hover effect', () => {
    renderItem(buildPublicMenuCocktail({ id: 1, cocktail: { imagePath: 'mojito.webp' } }));
    const link = screen.getByRole('link', { name: /Mojito/ });

    expect(link).toHaveClass('bg-surface', 'border-line', 'rounded-card', 'shadow-card');
    expect(link).toHaveClass('hover:border-line-strong', 'motion-safe:hover:-translate-y-0.5');
    expect(link.querySelector('img')?.parentElement).toHaveClass('photo-frame');
    expect(link.querySelector('img')?.className).not.toMatch(/scale/);
    expect(screen.getByRole('heading', { name: 'Mojito' })).toHaveClass(
      'font-serif',
      'text-card',
      'font-semibold',
    );
  });

  it('tells the cocktail page that the guest comes from the menu', async () => {
    const user = userEvent.setup();
    renderItem();

    await user.click(screen.getByRole('link', { name: /Mojito/ }));

    expect(screen.getByText('cocktail page, state: {"fromMenu":true}')).toBeInTheDocument();
  });

  // E-69 (U34): the recipe of an unavailable cocktail stays readable, its page says why
  it('greys out the photo of a cocktail switched on but out of stock and still opens it', async () => {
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
    expect(screen.getByText('cocktail page, state: {"fromMenu":true}')).toBeInTheDocument();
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

    const pill = screen.getByText('Currently unavailable');
    expect(pill).toHaveClass('on-media', 'bg-canvas/90', 'text-fg');
    // At the top left of the photo, as on the mock-ups
    expect(pill.parentElement?.matches('.cocktail-card > .photo-frame > div')).toBe(true);
    const overlay = readBraceBlock(cardCss, '& > .photo-frame > div {');
    expect(overlay).toContain('absolute top-0 inset-x-0');
    expect(overlay).toContain('p-[min(0.75rem,4vw)]');
  });

  it('puts the unavailable pill next to the name in a row, where the thumbnail is too small', () => {
    renderItem(
      buildPublicMenuCocktail({
        id: 1,
        cocktail: { isAvailable: true, available: false, imagePath: 'mojito.jpg' },
      }),
      'list',
    );

    const badge = screen.getByText('Currently unavailable');
    expect(badge).not.toHaveClass('on-media');
    expect(badge).toHaveClass('text-fg-soft');
    expect(badge.querySelector('[aria-hidden="true"]')).toHaveClass('bg-danger');
    expect(badge.parentElement?.parentElement).toContainElement(
      screen.getByRole('heading', { name: 'Mojito' }),
    );
    expect(screen.getByRole('link', { name: /Mojito/ }).querySelector('img')).toHaveClass(
      'grayscale',
    );
  });

  it('lets the badges of a row wrap under the name instead of squeezing it or leaving the card', () => {
    render(
      <MemoryRouter>
        <PublicCocktailItem
          menuCocktail={buildPublicMenuCocktail({
            id: 1,
            cocktail: { name: 'Le Grand Voyageur du Bout du Monde', available: false },
          })}
          menuSlug="summer"
          viewMode="list"
          showAvailability
          availability={buildAvailability({
            cocktailId: 1,
            maxServings: 999,
            unlimitedServings: true,
          })}
        />
      </MemoryRouter>,
    );

    const badges = screen.getByText('No stock limit').parentElement;
    expect(badges).toContainElement(screen.getByText('Currently unavailable'));
    expect(badges?.matches('.cocktail-title > div')).toBe(true);
    expect(badges).not.toHaveClass('shrink-0');
    const nameRow = badges?.parentElement;
    expect(nameRow).toContainElement(
      screen.getByRole('heading', { name: 'Le Grand Voyageur du Bout du Monde' }),
    );
    expect(nameRow).toHaveClass('cocktail-title');
    const wrapping = readBraceBlock(cardCss, '& .cocktail-title,');
    expect(wrapping).toContain('& .cocktail-title > div');
    expect(wrapping).toContain('flex-wrap');
    expect(wrapping).not.toContain('shrink-0');
    expect(screen.getByRole('link')).toHaveClass('cocktail-card', 'in-list');
    expect(listCss).toContain('flex-wrap');
    expect(nameRow?.parentElement).toHaveClass('cocktail-details', 'min-w-0');
    expect(readBraceBlock(listCss, '& > .cocktail-details {')).toContain('grow basis-40');
  });

  it('moves the stock badge between views and removes its wrapper when the session ends', () => {
    const menuCocktail = buildPublicMenuCocktail({ id: 1 });
    const availability = buildAvailability({ cocktailId: 1, maxServings: 3 });
    const card = (viewMode: 'grid' | 'list', showAvailability: boolean) => (
      <MemoryRouter>
        <PublicCocktailItem
          menuCocktail={menuCocktail}
          menuSlug="summer"
          viewMode={viewMode}
          showAvailability={showAvailability}
          availability={availability}
        />
      </MemoryRouter>
    );
    const { rerender } = render(card('list', true));
    const link = screen.getByRole('link');
    expect(link.querySelector('.cocktail-title')).toContainElement(screen.getByText('3 servings'));
    rerender(card('grid', true));
    expect(link).not.toHaveClass('in-list');
    expect(link.querySelector('.photo-frame')).toContainElement(screen.getByText('3 servings'));
    rerender(card('grid', false));
    expect(screen.queryByText('3 servings')).not.toBeInTheDocument();
    expect(link.querySelector('.photo-frame > div, .cocktail-title > div')).toBeNull();
  });

  it.each([
    [3, false, '3 servings', '3 doses', 'bg-warning'],
    [998, false, '998 servings', '998 doses', 'bg-success'],
    [999, false, '999 servings', '999 doses', 'bg-success'],
    [1166, false, '1166 servings', '1166 doses', 'bg-success'],
    [999, true, 'No stock limit', 'Sans limite de stock', 'bg-success'],
    [0, false, '0 servings', '0 dose', 'bg-danger'],
  ])(
    'shows %i servings (unlimited: %s) to a signed-in admin by the shared rule',
    async (maxServings, unlimitedServings, text, french, toneClass) => {
      render(
        <MemoryRouter>
          <PublicCocktailItem
            menuCocktail={buildPublicMenuCocktail({ id: 1 })}
            menuSlug="summer"
            viewMode="grid"
            showAvailability
            availability={buildAvailability({ cocktailId: 1, maxServings, unlimitedServings })}
          />
        </MemoryRouter>,
      );

      // An opaque pill on the photo, whose tone is the dot
      const pill = screen.getByText(text);
      expect(pill).toHaveClass('on-media');
      expect(pill.querySelector('[aria-hidden="true"]')).toHaveClass(toneClass);

      await act(() => i18n.changeLanguage('fr'));
      expect(screen.getByText(french)).toHaveClass('on-media');
    },
  );

  it.each([...FORMER_IN_STOCK, ...FORMER_OUT_OF_STOCK])(
    'reads a response from before the flag, in both languages: $name',
    async ({ availability, en, fr }) => {
      render(
        <MemoryRouter>
          <PublicCocktailItem
            menuCocktail={buildPublicMenuCocktail({
              id: 1,
              cocktail: { available: availability.availableToGuests },
            })}
            menuSlug="summer"
            viewMode="grid"
            showAvailability
            availability={availability}
          />
        </MemoryRouter>,
      );
      expect(screen.getByText(en)).toHaveClass('on-media');
      const unavailable = availability.isAvailable ? 0 : 1;
      expect(screen.queryAllByText('Currently unavailable')).toHaveLength(unavailable);

      await act(() => i18n.changeLanguage('fr'));
      expect(screen.getByText(fr)).toHaveClass('on-media');
    },
  );

  it.each([
    [false, '999 servings'],
    [true, 'No stock limit'],
  ])('follows an explicit flag (%s) whatever the lines', (unlimitedServings, text) => {
    // Lines that say the opposite of the flag
    const lines = unlimitedServings ? { ingredients: [buildMeasuredLine(999)] } : {};
    render(
      <MemoryRouter>
        <PublicCocktailItem
          menuCocktail={buildPublicMenuCocktail({ id: 1 })}
          menuSlug="summer"
          viewMode="list"
          showAvailability
          availability={buildAvailability({ maxServings: 999, unlimitedServings, ...lines })}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('shows a signed-in admin no servings for a cocktail switched off, only that it is unavailable (E-66)', () => {
    render(
      <MemoryRouter>
        <PublicCocktailItem
          menuCocktail={buildPublicMenuCocktail({
            id: 1,
            cocktail: { isAvailable: false, available: false },
          })}
          menuSlug="summer"
          viewMode="grid"
          showAvailability
          availability={buildAvailability({
            cocktailId: 1,
            maxServings: 14,
            offered: false,
            availableToGuests: false,
          })}
        />
      </MemoryRouter>,
    );

    expect(screen.queryByText('14 servings')).not.toBeInTheDocument();
    expect(screen.getByText('Currently unavailable')).toBeInTheDocument();
  });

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

  it('keeps an unavailable cocktail in the tab order, as a link like the others', () => {
    renderItem(
      buildPublicMenuCocktail({ id: 1, cocktail: { isAvailable: true, available: false } }),
    );

    const link = screen.getByRole('link', { name: /Mojito/ });
    expect(link).not.toHaveAttribute('aria-disabled');
    expect(link).not.toHaveAttribute('tabindex');
    expect(link).toHaveClass('hover:border-line-strong');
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
      '(min-width: 88rem) 19.25rem, (min-width: 76.625rem) 23vw, (min-width: 56.25rem) 30vw, (min-width: 37rem) 45vw, 92vw',
    );
    expect(photo).toHaveAttribute('loading', 'lazy');
    expect(photo).toHaveAttribute('decoding', 'async');
  });

  it('shows a 4:3 photo in a card', () => {
    renderItem(buildPublicMenuCocktail({ id: 1, cocktail: { imagePath: 'mojito.webp' } }));
    const photo = screen.getByRole('link', { name: /Mojito/ }).querySelector('img');

    expect(photo?.parentElement).toHaveClass('photo-frame');
    expect(screen.getByRole('link')).not.toHaveClass('in-list');
    expect(readBraceBlock(gridCss, '& > .photo-frame {')).toContain('aspect-[4/3]');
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
      expect(photo?.parentElement?.matches('.cocktail-card.in-list > .photo-frame')).toBe(true);
      expect(readBraceBlock(listCss, '& > .photo-frame {')).toContain('size-22 shrink-0');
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
