import { Fragment, Suspense, useState, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../hooks/useLocalizedName';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useAuth } from '../../contexts/AuthContext';
import { lazyWithAdminMessages } from '../../i18n/lazyWithAdminMessages';
import { useCachedPublicMenu, usePublicCocktail } from '../../queries/public';
import type { PublicCocktail, PublicCocktailIngredient, PublicMenu } from '../../types';
import Button from '../../components/ui/Button';
import { buttonClasses } from '../../components/ui/buttonClasses';
import UnitConverter from '../../components/ui/UnitConverter';
import Badge from '../../components/ui/Badge';
import UploadedPhoto from '../../components/ui/UploadedPhoto';
import { cx } from '../../components/ui/classNames';
import { isModifiedClick } from '../../utils/linkClick';
import { parseTags } from '../../utils/parseTags';
import CocktailSkeleton from './CocktailSkeleton';
import GlassCountField from './GlassCountField';
import NotFoundState from './NotFoundState';
import PublicErrorState from './PublicErrorState';
import type { CocktailLinkState } from './PublicCocktailItem';
import { useScrollRestoration } from './useScrollRestoration';
import { RECIPE_CONTAINER, RECIPE_TEXT_CONTAINER } from './publicLayout';

// Displayed photo width: the whole column below lg, then the left column (5/12 of a
// container that stops at 72rem, less its gap).
const PHOTO_SIZES = '(min-width: 72rem) 26rem, (min-width: 64rem) 36vw, 92vw';

// Only the signed-in admin exports a recipe (E-69): out of the first load of the guests
const ExportCocktailButton = lazyWithAdminMessages(
  () => import('../../components/ui/ExportCocktailButton'),
);

// Small capitals in the muted color, followed by a brass rule (index.css)
const SECTION_TITLE_CLASSES = 'eyebrow rule-after';

/** The name of the cocktail's section in the menu, when it is in one. */
function sectionName(menu: PublicMenu | undefined, cocktailId: number): string | undefined {
  const sectionId = menu?.cocktails.find((item) => item.cocktailId === cocktailId)?.menuSectionId;
  return menu?.sections.find((section) => section.id === sectionId)?.name;
}

/**
 * The recipe lines, each with a key that survives a refresh. Saving a recipe gives its lines new
 * ids, so a line is known by its source: the unit a guest chose, the open list and the focus
 * follow it when its quantity or its place changes. Lines of the same source are told apart by
 * their order only: if they are swapped, or the first one removed, the choice stays at its order.
 */
function keyedLines({ id, ingredients }: PublicCocktail): [string, PublicCocktailIngredient][] {
  const occurrences = new Map<string, number>();
  return ingredients.map((line) => {
    const sourceId = (line.bottle ?? line.category ?? line.ingredient)?.id;
    const source = `${id}-${line.sourceType}-${sourceId}`;
    const occurrence = occurrences.get(source) ?? 0;
    occurrences.set(source, occurrence + 1);
    return [`${source}-${occurrence}`, line];
  });
}

export default function CocktailPublicPage() {
  const { t } = useTranslation();
  const { id, slug } = useParams();
  const { data: cocktail, error, refetch, isFetching } = usePublicCocktail(Number(id));
  const notFoundTitle = t('public.cocktailNotFound');
  usePageTitle(cocktail === null ? notFoundTitle : cocktail?.name);
  useScrollRestoration(Boolean(cocktail));

  const menuPath = slug ? `/menu/${slug}` : '/';

  if (cocktail === null) {
    return <NotFoundState title={notFoundTitle} linkTo={menuPath} linkLabel={t('public.back')} />;
  }
  if (cocktail) {
    // Keyed: the number of glasses goes back to one on another recipe
    return <CocktailRecipe key={cocktail.id} cocktail={cocktail} slug={slug} menuPath={menuPath} />;
  }
  if (error) {
    return (
      <PublicErrorState
        loadErrorTitle={t('public.cocktailLoadError')}
        onRetry={() => refetch()}
        isRetrying={isFetching}
      />
    );
  }
  return <CocktailSkeleton />;
}

interface CocktailRecipeProps {
  cocktail: PublicCocktail;
  slug: string | undefined;
  menuPath: string;
}

function CocktailRecipe({ cocktail, slug, menuPath }: CocktailRecipeProps) {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const [glasses, setGlasses] = useState(1);
  const cameFromMenu = (location.state as CocktailLinkState | null)?.fromMenu === true;
  const tags = parseTags(cocktail.tags);
  // Coming from the menu, the cache holds it: its name and the cocktail's section, without
  // a request. On a direct visit, the generic back link and no eyebrow.
  const menu = useCachedPublicMenu(slug);
  const section = sectionName(menu, cocktail.id);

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
    <div
      className={cx(
        cocktail.imagePath ? RECIPE_CONTAINER : RECIPE_TEXT_CONTAINER,
        'recipe-page py-8',
      )}
    >
      <Link
        to={menuPath}
        onClick={handleBack}
        // The menu's name alone would not say where the link leads
        aria-label={menu ? `${t('public.back')}, ${menu.name}` : undefined}
        className="inline-flex items-center gap-2 min-h-11 mb-4 text-sm font-medium text-fg-muted hover:text-fg transition-colors wrap-anywhere print:hidden"
      >
        <span aria-hidden="true">←</span> {menu ? menu.name : t('public.back')}
      </Link>

      {/*
        Recipe card - printable. From lg, the photo stands on the left and stays in view
        while the recipe scrolls. On paper, lg reads the sheet: a wide one keeps the photo on the
        left too, in a narrower column (index.css).
      */}
      <div
        className={cx(
          cocktail.imagePath && 'lg:grid lg:grid-cols-[5fr_7fr] lg:gap-14 lg:items-start',
        )}
        id="recipe-card"
      >
        {cocktail.imagePath && (
          <div className="photo-frame aspect-[4/3] lg:aspect-[4/5] overflow-hidden rounded-card shadow-card lg:sticky lg:top-[calc(var(--header-h)+1.5rem)]">
            <UploadedPhoto
              imagePath={cocktail.imagePath}
              sizes={PHOTO_SIZES}
              // The largest element of the page: fetched first, never lazily
              fetchPriority="high"
              alt={cocktail.name}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        <article
          className={cx(
            'flex flex-col gap-7 min-w-0 wrap-break-word',
            cocktail.imagePath && 'pt-6 lg:pt-2',
          )}
        >
          <div className="flex flex-col gap-3">
            {section && <p className="eyebrow">{section}</p>}
            <h1 className="font-serif text-display font-semibold">{cocktail.name}</h1>
            {/* A shared link or an address still opens the recipe: it says the bar cannot make it now */}
            {!cocktail.available && (
              <Badge tone="danger" className="self-start">
                {t('public.unavailable')}
              </Badge>
            )}
            {cocktail.description && (
              <p className="font-serif italic font-medium text-xl sm:text-2xl leading-snug text-fg-soft">
                {cocktail.description}
              </p>
            )}
            {tags.length > 0 && <p className="text-sm text-fg-muted">{tags.join(' · ')}</p>}
          </div>

          {user && cocktail.notes && (
            <div className="rounded-card border border-line bg-surface p-4">
              <h2 className="eyebrow mb-2">{t('cocktails.notes')}</h2>
              <p className="text-sm leading-6 text-fg-soft whitespace-pre-wrap">{cocktail.notes}</p>
            </div>
          )}

          {cocktail.ingredients && cocktail.ingredients.length > 0 && (
            <section className="flex flex-col gap-3.5">
              {/* On paper, one line for both: another would push a line to the next small page. Its
                  gaps are in points, which leave the room to the words when the text is larger. */}
              <div className="flex flex-col gap-3.5 print:flex-row print:gap-[18pt]">
                <h2 className={cx(SECTION_TITLE_CLASSES, 'print:gap-[10.5pt]')}>
                  {t('public.ingredients')}
                </h2>
                <GlassCountField glasses={glasses} onChange={setGlasses} />
              </div>
              {/* One column of quantities, aligned, in tabular figures */}
              <dl className="quantity-list">
                {keyedLines(cocktail).map(([key, ing]) => (
                  <Fragment key={key}>
                    <dt className="font-semibold tabular-nums">
                      {/* The stored quantity is multiplied, never one already rounded */}
                      <UnitConverter quantity={ing.quantity * glasses} unit={ing.unit} />
                    </dt>
                    <dd className="text-fg-soft">
                      {ingredientName(ing)}
                      {user && ing.preferredBottles && ing.preferredBottles.length > 0 && (
                        <span className="mt-1 block text-sm text-fg-muted">
                          <span className="eyebrow">{t('cocktails.preferredBottles')}</span>{' '}
                          {ing.preferredBottles
                            .map((preferredBottle) => preferredBottle.bottle?.name || '')
                            .join(' · ')}
                        </span>
                      )}
                    </dd>
                  </Fragment>
                ))}
              </dl>
            </section>
          )}

          {cocktail.instructions && cocktail.instructions.length > 0 && (
            <section className="flex flex-col gap-3.5">
              <h2 className={SECTION_TITLE_CLASSES}>{t('public.instructions')}</h2>
              {glasses > 1 && (
                <p className="text-sm text-fg-muted">{t('public.stepsForOneGlass')}</p>
              )}
              <ol className="flex flex-col gap-3.5">
                {cocktail.instructions.map((inst) => (
                  <li
                    key={inst.id}
                    className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3 items-baseline"
                  >
                    {/* Numbered in brass figures, without a pill; lining, as Cormorant's
                        old-style 1 reads as a small capital I */}
                    <span className="font-serif text-2xl font-semibold text-accent lining-nums">
                      {inst.stepNumber}
                    </span>
                    <span className="text-fg-soft leading-relaxed">{inst.text}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </article>
      </div>

      {/* Secondary actions: guests come to read the recipe, not to export it */}
      <div className="flex justify-center gap-3 mt-10 print:hidden">
        {user && (
          <Suspense fallback={null}>
            <ExportCocktailButton
              cocktailId={cocktail.id}
              isPublic
              className={buttonClasses({ variant: 'secondary', size: 'sm' })}
            />
          </Suspense>
        )}
        <Button variant="secondary" size="sm" onClick={() => window.print()}>
          <span aria-hidden="true">🖨️</span> {t('public.print')}
        </Button>
      </div>
    </div>
  );
}
