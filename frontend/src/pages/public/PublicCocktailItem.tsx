import { memo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../hooks/useLocalizedName';
import type {
  CocktailAvailability,
  PublicCocktailIngredient,
  PublicMenuCocktail,
} from '../../types';
import Badge from '../../components/ui/Badge';
import ServingsBadge from '../../components/ui/ServingsBadge';
import UploadedPhoto from '../../components/ui/UploadedPhoto';
import { cx } from '../../components/ui/classNames';
import { parseTags } from '../../utils/parseTags';

// Beyond four ingredients a card becomes a wall of pills: the rest is summed up as "+N".
const MAX_VISIBLE_INGREDIENTS = 4;

// Displayed photo widths in CARD_GRID (publicLayout.ts): one column (92vw), two from 40.25rem
// (45vw), three from 61.5rem (30vw), four from 83rem (22vw), then 19.25rem once the
// container stops at 88rem. The list thumbnail is a 5.5rem (88 px) square.
const GRID_PHOTO_SIZES =
  '(min-width: 88rem) 19.25rem, (min-width: 83rem) 22vw, (min-width: 61.5rem) 30vw, (min-width: 40.25rem) 45vw, 92vw';
const LIST_PHOTO_SIZES = '5.5rem';

/** Lets the cocktail page go back in history instead of loading the menu again. */
export interface CocktailLinkState {
  fromMenu: true;
}

interface PublicCocktailItemProps {
  menuCocktail: PublicMenuCocktail;
  menuSlug: string;
  viewMode: 'grid' | 'list';
  availability?: CocktailAvailability;
  showAvailability: boolean;
}

function PublicCocktailItem({
  menuCocktail,
  menuSlug,
  viewMode,
  availability,
  showAvailability,
}: PublicCocktailItemProps) {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const cocktail = menuCocktail.cocktail;
  // `available` combines the admin's manual switch and the stock (computed by the server)
  const isUnavailable = cocktail.available === false;
  const isList = viewMode === 'list';
  const ingredients = cocktail.ingredients ?? [];
  const tags = parseTags(cocktail.tags);
  const hiddenIngredientCount = ingredients.length - MAX_VISIBLE_INGREDIENTS;
  const linkState: CocktailLinkState = { fromMenu: true };
  // Shown to a signed-in admin only.
  const servings = showAvailability && availability ? availability.maxServings : null;
  // The 88 px thumbnail of a row is too small for the "unavailable" pill: it goes next to the name.
  const unavailableByName = isUnavailable && isList;

  const ingredientName = (ingredient: PublicCocktailIngredient) =>
    ingredient.bottle?.name ||
    (ingredient.category ? localize(ingredient.category) : null) ||
    (ingredient.ingredient ? localize(ingredient.ingredient) : null);
  const ingredientNames = ingredients.map(ingredientName).filter(Boolean);

  return (
    <Link
      to={`/menu/${menuSlug}/cocktail/${cocktail.id}`}
      state={linkState}
      className={cx(
        'group bg-surface border border-line rounded-xl overflow-hidden transition-all duration-300 motion-reduce:transition-none',
        isList && 'flex items-center gap-3 p-3',
        // Only the photo fades out: the name stays readable for a guest who looks for it.
        isUnavailable
          ? 'cursor-default'
          : 'hover:border-accent/50 hover:shadow-lg hover:shadow-accent/5',
      )}
      onClick={(event) => isUnavailable && event.preventDefault()}
      // An unavailable cocktail does not open: out of the tab order, announced as disabled.
      aria-disabled={isUnavailable || undefined}
      tabIndex={isUnavailable ? -1 : undefined}
    >
      <div
        className={cx(
          isList ? 'size-22 shrink-0 rounded-lg' : 'aspect-[4/3]',
          'relative bg-canvas flex items-center justify-center overflow-hidden',
        )}
      >
        {/* Decorative: the cocktail's name in the heading already names the link. */}
        {cocktail.imagePath ? (
          <UploadedPhoto
            imagePath={cocktail.imagePath}
            sizes={isList ? LIST_PHOTO_SIZES : GRID_PHOTO_SIZES}
            loading="lazy"
            alt=""
            className={cx(
              'w-full h-full object-cover',
              isUnavailable
                ? 'grayscale'
                : 'motion-safe:group-hover:scale-105 transition-transform duration-300 motion-reduce:transition-none',
            )}
          />
        ) : (
          <span
            aria-hidden="true"
            className={cx(isList ? 'text-3xl' : 'text-5xl', isUnavailable && 'grayscale')}
          >
            🍸
          </span>
        )}
        {isUnavailable && !isList && (
          <Badge tone="danger" onMedia className="absolute top-2 right-2 max-w-[calc(100%-1rem)]">
            {t('public.unavailable')}
          </Badge>
        )}
      </div>

      <div className={isList ? 'flex-1 min-w-0' : 'p-5'}>
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 mb-2">
          <h2
            className={cx(
              isList ? 'text-lg' : 'text-xl',
              'font-serif font-bold transition-colors',
              isUnavailable ? 'text-fg-muted' : 'text-fg group-hover:text-accent',
            )}
          >
            {cocktail.name}
          </h2>
          {(servings !== null || unavailableByName) && (
            <div className="flex shrink-0 items-center gap-2">
              {servings !== null && <ServingsBadge maxServings={servings} />}
              {unavailableByName && <Badge tone="danger">{t('public.unavailable')}</Badge>}
            </div>
          )}
        </div>

        {cocktail.description && (
          <p className={`text-fg-muted text-sm ${isList ? 'line-clamp-1' : 'line-clamp-2'}`}>
            {cocktail.description}
          </p>
        )}

        {/* A row stays one glance long: no tags, and the ingredients on one line. */}
        {!isList && tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {tags.map((tag, index) => (
              <span
                key={index}
                className="text-xs bg-accent/10 text-accent px-2 py-0.5 rounded border border-accent/20"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}

        {isList && ingredientNames.length > 0 && (
          <p className="mt-1 text-xs text-fg-muted truncate">{ingredientNames.join(' · ')}</p>
        )}

        {!isList && ingredients.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {ingredients.slice(0, MAX_VISIBLE_INGREDIENTS).map((ingredient) => (
              <span
                key={ingredient.id}
                className="text-xs bg-canvas text-fg-muted px-2 py-1 rounded"
              >
                {ingredientName(ingredient)}
              </span>
            ))}
            {hiddenIngredientCount > 0 && (
              <span className="text-xs text-fg-muted px-2 py-1">
                <span aria-hidden="true">+{hiddenIngredientCount}</span>
                <span className="sr-only">
                  {t('public.moreIngredients', { count: hiddenIngredientCount })}
                </span>
              </span>
            )}
          </div>
        )}
      </div>
    </Link>
  );
}

// The menu re-renders on every keystroke of the search: unchanged cards are skipped.
export default memo(PublicCocktailItem);
