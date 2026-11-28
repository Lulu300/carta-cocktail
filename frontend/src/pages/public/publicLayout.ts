/**
 * Widths shared by the public pages. The side margin grows with the screen; it is a
 * variable so that a full-bleed bar (the sticky menu toolbar) can cancel it.
 */
export const PAGE_GUTTER = '[--page-gutter:clamp(1rem,4vw,3rem)] px-(--page-gutter)';

/** Home page and menus: wide enough for four or five cards on a large screen. */
export const PAGE_CONTAINER = `mx-auto w-full max-w-[88rem] ${PAGE_GUTTER}`;

/** Cocktail page with a photo: two columns from `lg`, photo and recipe. */
export const RECIPE_CONTAINER = `mx-auto w-full max-w-[72rem] ${PAGE_GUTTER}`;

/** Cocktail page without a photo: the recipe alone, at a readable line length. */
export const RECIPE_TEXT_CONTAINER = `mx-auto w-full max-w-2xl ${PAGE_GUTTER}`;

/**
 * As many columns of at least 18rem as the container holds: one on a phone, two on a
 * tablet, three at 1280 px, four from 1920 px. An embedded menu (iframe) follows its frame.
 */
export const CARD_GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-[clamp(1rem,2vw,1.75rem)]';

/** Compact rows of the list view: one column on a phone, two side by side from about 1000 px. */
export const ROW_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,28rem),1fr))] gap-3';
