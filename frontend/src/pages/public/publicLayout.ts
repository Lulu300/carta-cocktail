/**
 * Widths shared by the public pages. The side margin grows with the screen; it is a
 * variable so that a full-bleed bar (the sticky menu toolbar) can cancel it.
 */
export const PAGE_GUTTER = '[--page-gutter:clamp(1rem,4vw,3rem)] px-(--page-gutter)';

/** Home page and menus: wide enough for four cards from 1280 px. */
export const PAGE_CONTAINER = `mx-auto w-full max-w-[88rem] ${PAGE_GUTTER}`;

/**
 * Cocktail page with a photo: two columns from `lg`, photo and recipe. The width is a variable, as
 * for the next one: `recipe-page` (index.css) reads it to place the recipe on a screen.
 */
export const RECIPE_CONTAINER = `mx-auto w-full [--recipe-width:72rem] max-w-(--recipe-width) ${PAGE_GUTTER}`;

/** Cocktail page without a photo: the recipe alone, at a readable line length. */
export const RECIPE_TEXT_CONTAINER = `mx-auto w-full [--recipe-width:42rem] max-w-(--recipe-width) ${PAGE_GUTTER}`;

/**
 * As many columns of at least 16.5rem as the container holds: one on a phone (375 px), two
 * on a tablet (768 px), three from 900 px, four from about 1226 px (1280 and 1920 px, as on
 * the validated mock-up); five never fit in the 88rem container. An embedded menu (iframe)
 * follows its frame.
 */
export const CARD_GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(min(100%,16.5rem),1fr))] gap-[clamp(1rem,2vw,1.75rem)]';

/** Compact rows of the list view: one column on a phone, two side by side from about 1000 px. */
export const ROW_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,28rem),1fr))] gap-3';
