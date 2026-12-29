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

// Displayed photo widths in CARD_GRID (publicLayout.ts): one column (92vw), two from 37rem
// (45vw), three from 56.25rem (30vw), four from 76.625rem (23vw), then 19.25rem once the
// container stops at 88rem. The list thumbnail is a 5.5rem (88 px) square.
const GRID_PHOTO_SIZES =
  '(min-width: 88rem) 19.25rem, (min-width: 76.625rem) 23vw, (min-width: 56.25rem) 30vw, (min-width: 37rem) 45vw, 92vw';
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
  const linkState: CocktailLinkState = { fromMenu: true };
  // Shown to a signed-in admin only, and not for a cocktail the admin switched off (E-66).
  const stock = showAvailability && availability?.offered ? availability : null;
  const hasBadges = stock !== null || isUnavailable;
  // Pills on the photo of a card. The 88 px thumbnail of a row is too small for them: there
  // they go next to the name, as a dot and a text.
  const badges = (
    <>
      {stock && <ServingsBadge availability={stock} onMedia={!isList} bare={isList} />}
      {isUnavailable && (
        <Badge tone="danger" onMedia={!isList} bare={isList}>
          {t('public.unavailable')}
        </Badge>
      )}
    </>
  );

  const ingredientName = (ingredient: PublicCocktailIngredient) =>
    ingredient.bottle?.name ||
    (ingredient.category ? localize(ingredient.category) : null) ||
    (ingredient.ingredient ? localize(ingredient.ingredient) : null);
  const ingredientLine = (cocktail.ingredients ?? [])
    .map(ingredientName)
    .filter(Boolean)
    .join(' · ');

  return (
    <Link
      to={`/menu/${menuSlug}/cocktail/${cocktail.id}`}
      state={linkState}
      className={cx(
        'group bg-surface border border-line rounded-card overflow-hidden shadow-card transition duration-200 motion-reduce:transition-none',
        isList ? 'flex flex-wrap items-center gap-3 p-2.5' : 'flex flex-col',
        // One hover effect: a stronger border and a lift of 2 px. An unavailable cocktail
        // opens too: its page shows the recipe and says the bar cannot make it now (E-69).
        'hover:border-line-strong motion-safe:hover:-translate-y-0.5',
      )}
    >
      <div
        className={cx(
          isList ? 'size-22 shrink-0 rounded-control' : 'aspect-[4/3]',
          'photo-frame bg-surface-2 flex items-center justify-center overflow-hidden',
        )}
      >
        {/* Decorative: the cocktail's name in the heading already names the link. */}
        {cocktail.imagePath ? (
          <UploadedPhoto
            imagePath={cocktail.imagePath}
            sizes={isList ? LIST_PHOTO_SIZES : GRID_PHOTO_SIZES}
            loading="lazy"
            alt=""
            // Only the photo fades out: the name stays readable for a guest who looks for it.
            className={cx('w-full h-full object-cover', isUnavailable && 'grayscale')}
          />
        ) : (
          <span
            aria-hidden="true"
            className={cx(isList ? 'text-3xl' : 'text-5xl', isUnavailable && 'grayscale')}
          >
            🍸
          </span>
        )}
        {/* Limit the inset so both badges still fit over a narrow photo at 200% text. */}
        {!isList && hasBadges && (
          <div className="absolute top-0 inset-x-0 flex flex-wrap gap-1.5 p-[min(0.75rem,4vw)]">
            {badges}
          </div>
        )}
      </div>

      {/* Below 10rem of text space, give the name and badges a full row under the thumbnail. */}
      <div
        className={cx('flex flex-col min-w-0', isList ? 'grow basis-40 gap-0.5' : 'gap-1.5 p-4')}
      >
        {/* The badges go under the name when both do not fit: a long name keeps its width */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
          <h2
            className={cx(
              'font-serif text-card font-semibold wrap-anywhere',
              isUnavailable ? 'text-fg-muted' : 'text-fg',
            )}
          >
            {cocktail.name}
          </h2>
          {isList && hasBadges && <div className="flex flex-wrap gap-x-2 gap-y-0.5">{badges}</div>}
        </div>

        {cocktail.description && (
          <p
            className={cx('text-fg-muted', isList ? 'text-meta truncate' : 'text-sm line-clamp-2')}
          >
            {cocktail.description}
          </p>
        )}

        {/* One line of text, cut with an ellipsis: the recipe lists them all. */}
        {ingredientLine && (
          <p className={cx('text-fg-soft truncate', isList ? 'text-xs' : 'mt-1 text-meta')}>
            {ingredientLine}
          </p>
        )}
      </div>
    </Link>
  );
}

// The menu re-renders on every keystroke of the search: unchanged cards are skipped.
export default memo(PublicCocktailItem);
