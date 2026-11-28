import type { MouseEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../hooks/useLocalizedName';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useAuth } from '../../contexts/AuthContext';
import { usePublicCocktail } from '../../queries/public';
import type { PublicCocktail, PublicCocktailIngredient } from '../../types';
import Button from '../../components/ui/Button';
import UnitConverter from '../../components/ui/UnitConverter';
import ExportCocktailButton from '../../components/ui/ExportCocktailButton';
import UploadedPhoto from '../../components/ui/UploadedPhoto';
import { cx } from '../../components/ui/classNames';
import CocktailSkeleton from './CocktailSkeleton';
import PublicErrorState from './PublicErrorState';
import type { CocktailLinkState } from './PublicCocktailItem';
import { useScrollRestoration } from './useScrollRestoration';
import { RECIPE_CONTAINER, RECIPE_TEXT_CONTAINER } from './publicLayout';

// Displayed photo width: the whole card below lg, then the left column (5/12 of the card,
// less its padding) of a container that stops at 72rem.
const PHOTO_SIZES = '(min-width: 72rem) 26rem, (min-width: 64rem) 36vw, 92vw';

const SECTION_TITLE_CLASSES =
  'text-sm font-serif font-bold uppercase tracking-wider text-accent print:text-gray-800';

function isModifiedClick(event: MouseEvent) {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

export default function CocktailPublicPage() {
  const { t } = useTranslation();
  const { id, slug } = useParams();
  const { data: cocktail, error, refetch, isFetching } = usePublicCocktail(Number(id));
  usePageTitle(cocktail?.name);
  useScrollRestoration(Boolean(cocktail));

  const menuPath = slug ? `/menu/${slug}` : '/';

  if (cocktail) return <CocktailRecipe cocktail={cocktail} menuPath={menuPath} />;
  if (error) {
    return (
      <PublicErrorState
        error={error}
        loadErrorTitle={t('public.cocktailLoadError')}
        notFound={{
          title: t('public.cocktailNotFound'),
          linkTo: menuPath,
          linkLabel: t('public.back'),
        }}
        onRetry={() => refetch()}
        isRetrying={isFetching}
      />
    );
  }
  return <CocktailSkeleton />;
}

function CocktailRecipe({ cocktail, menuPath }: { cocktail: PublicCocktail; menuPath: string }) {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const cameFromMenu = (location.state as CocktailLinkState | null)?.fromMenu === true;

  // Coming from the menu, going back in history keeps the menu from the cache and
  // its scroll position. Opened directly (shared link, new tab), the link leads to the menu.
  const handleBack = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!cameFromMenu || isModifiedClick(event)) return;
    event.preventDefault();
    void navigate(-1);
  };

  const ingredientName = (ing: PublicCocktailIngredient) => {
    if (ing.bottle) return ing.bottle.name;
    if (ing.category) return localize(ing.category);
    if (ing.ingredient) return localize(ing.ingredient);
    return '?';
  };

  return (
    <div className={cx(cocktail.imagePath ? RECIPE_CONTAINER : RECIPE_TEXT_CONTAINER, 'py-8')}>
      <Link
        to={menuPath}
        onClick={handleBack}
        className="text-accent hover:text-accent-soft mb-6 inline-flex items-center gap-2 text-sm print:hidden"
      >
        <span aria-hidden="true">←</span> {t('public.back')}
      </Link>

      {/*
        Recipe card - printable. From lg, the photo stands on the left and stays in view
        while the recipe scrolls; a printed page is narrower than lg, so it keeps one column.
      */}
      <div
        className={cx(
          'bg-surface border border-line rounded-xl print:border-gray-300 print:bg-white print:text-black print:rounded-none',
          cocktail.imagePath && 'lg:grid lg:grid-cols-[5fr_7fr]',
        )}
        id="recipe-card"
      >
        {cocktail.imagePath && (
          <div className="lg:p-6 lg:pr-0">
            <div className="aspect-video lg:aspect-[4/5] overflow-hidden rounded-t-xl lg:rounded-lg lg:sticky lg:top-[calc(var(--header-h)+1.5rem)]">
              <UploadedPhoto
                imagePath={cocktail.imagePath}
                sizes={PHOTO_SIZES}
                // The largest element of the page: fetched first, never lazily
                fetchPriority="high"
                alt={cocktail.name}
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        )}

        <div className="p-5 sm:p-8 min-w-0">
          <h1 className="text-3xl font-bold font-serif text-accent print:text-black mb-2">
            {cocktail.name}
          </h1>
          {cocktail.description && (
            <p className="text-fg-muted print:text-gray-600 text-lg mb-6 italic">
              {cocktail.description}
            </p>
          )}

          {user && cocktail.notes && (
            <div className="mb-6 rounded-xl border border-accent/20 bg-accent/5 p-4 print:border-gray-300 print:bg-gray-50">
              <h2 className={`${SECTION_TITLE_CLASSES} mb-2`}>{t('cocktails.notes')}</h2>
              <p className="text-sm leading-6 text-fg-soft print:text-black whitespace-pre-wrap">
                {cocktail.notes}
              </p>
            </div>
          )}

          {cocktail.ingredients && cocktail.ingredients.length > 0 && (
            <div className="mb-6">
              <h2 className={`${SECTION_TITLE_CLASSES} mb-3`}>{t('public.ingredients')}</h2>
              <ul className="space-y-2">
                {cocktail.ingredients.map((ing) => (
                  <li
                    key={ing.id}
                    className="rounded-lg border border-transparent print:border-none"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 bg-accent print:bg-gray-800 rounded-full flex-shrink-0"
                      />
                      <span className="text-fg-soft print:text-black">
                        <UnitConverter
                          quantity={ing.quantity}
                          unit={ing.unit?.abbreviation || ''}
                        />{' '}
                        <span>{ingredientName(ing)}</span>
                      </span>
                    </div>

                    {user && ing.preferredBottles && ing.preferredBottles.length > 0 && (
                      <div className="ml-6 mt-2 flex flex-wrap gap-2">
                        <span className="text-xs font-medium uppercase tracking-wider text-fg-muted print:text-gray-600">
                          {t('cocktails.preferredBottles')}
                        </span>
                        {ing.preferredBottles.map((preferredBottle) => (
                          <span
                            key={preferredBottle.id}
                            className="rounded-full border border-accent/20 bg-accent/10 px-2.5 py-1 text-xs text-accent-pale print:border-gray-300 print:bg-gray-100 print:text-gray-800"
                          >
                            {preferredBottle.bottle?.name || ''}
                          </span>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="border-t border-line print:border-gray-300 my-6" />

          {cocktail.instructions && cocktail.instructions.length > 0 && (
            <div className="mb-6">
              <h2 className={`${SECTION_TITLE_CLASSES} mb-3`}>{t('public.instructions')}</h2>
              <ol className="space-y-3">
                {cocktail.instructions.map((inst) => (
                  <li key={inst.id} className="flex gap-3">
                    <span className="flex-shrink-0 w-6 h-6 bg-accent/10 print:bg-gray-100 text-accent print:text-gray-800 rounded-full flex items-center justify-center text-xs font-bold">
                      {inst.stepNumber}
                    </span>
                    <span className="text-fg-soft print:text-black pt-0.5">{inst.text}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </div>

      {/* Secondary actions: guests come to read the recipe, not to export it */}
      <div className="flex justify-center gap-3 mt-6 print:hidden">
        <ExportCocktailButton
          cocktailId={cocktail.id}
          isPublic
          className="inline-flex items-center justify-center rounded-lg border border-accent/30 px-3 py-1.5 text-sm text-accent hover:bg-accent/10 transition-colors"
        />
        <Button variant="secondary" size="sm" onClick={() => window.print()}>
          <span aria-hidden="true">🖨️</span> {t('public.print')}
        </Button>
      </div>
    </div>
  );
}
