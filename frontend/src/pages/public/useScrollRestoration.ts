import { useLayoutEffect, useRef, useState } from 'react';
import { matchRoutes, useLocation, useNavigationType } from 'react-router-dom';

// The pages using this hook in App.tsx. Let the router decode and match
// paths so alternate casing and encoded segments also get a distinct key.
const RESTORED_ROUTES = [
  { path: '/' },
  { path: '/menu/:slug' },
  { path: '/menu/:slug/cocktail/:id' },
];

const SCROLL_PREFIX = 'carta:scroll:';
const SEARCH_PREFIX = 'carta:menu-search:';

/** What a guest narrowed a menu down to. */
export interface MenuSearch {
  query: string;
  availableOnly: boolean;
}

/** The whole menu, as a guest first sees it. */
export const WHOLE_MENU: MenuSearch = { query: '', availableOnly: false };

type EntryValue = number | (MenuSearch & { menuId: number }) | null;

// If the browser blocks storage or the quota is full, back/forward still work
// in this document. Keep clears here too, in case an older value remains on disk.
const fallback = new Map<string, EntryValue>();

function readEntry(key: string): unknown {
  if (fallback.has(key)) return fallback.get(key);
  try {
    const saved = sessionStorage.getItem(key);
    return saved === null ? null : JSON.parse(saved);
  } catch {
    return null;
  }
}

function saveEntry(key: string, value: EntryValue) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
    fallback.delete(key);
  } catch {
    fallback.set(key, value);
  }
}

/**
 * BrowserRouter reads history.state.key on startup. A new document can have
 * no key ("default" on every visit) or inherit one when the user pastes the
 * current URL. Give each direct visit a key without erasing any older entry.
 * Reloads and history traversals still belong to the original visit.
 */
export function prepareHistoryEntry() {
  if (!matchRoutes(RESTORED_ROUTES, window.location.pathname)) return;
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const state = window.history.state;
  if (state?.key && navigation?.type !== 'navigate') return;

  // getRandomValues also works on a local HTTP network without a secure context.
  const key = crypto.getRandomValues(new Uint32Array(2)).join('-');
  const next = { ...state, key };
  // A directly reopened recipe must use its real menu link, even if Chrome
  // retained the state that originally let that recipe go back one entry.
  if (navigation?.type === 'navigate' && state?.usr?.fromMenu) next.usr = null;
  window.history.replaceState(next, '');
}

// Run once, before BrowserRouter reads the initial location.
prepareHistoryEntry();

/**
 * MenuContent remounts per entry. Seed the first render so useDeferredValue
 * already filters the menu before the layout effect restores the position.
 */
export function useMenuSearch(menuId: number) {
  const { key } = useLocation();
  const storageKey = SEARCH_PREFIX + key;
  const [search, setSearch] = useState<MenuSearch>(() => {
    const saved = readEntry(storageKey) as Partial<MenuSearch & { menuId: number }> | null;
    if (saved?.menuId !== menuId) return WHOLE_MENU;
    return {
      query: typeof saved.query === 'string' ? saved.query : '',
      availableOnly: saved.availableOnly === true,
    };
  });

  function changeSearch(value: MenuSearch) {
    setSearch(value);
    saveEntry(storageKey, value.query || value.availableOnly ? { menuId, ...value } : null);
  }

  return [search, changeSearch] as const;
}

/**
 * Keeps the scroll position of a page across history navigation.
 * The position is saved per history entry when leaving the page, and restored on
 * back/forward once the page content is rendered (`ready`). A new navigation
 * starts at the top, even when the content comes from the cache.
 */
export function useScrollRestoration(ready: boolean) {
  const { key } = useLocation();
  const navigationType = useNavigationType();
  const handledKey = useRef<string | null>(null);

  // A layout cleanup runs before the page is removed from the DOM: the document
  // still has its full height, so the browser has not clamped the position yet.
  useLayoutEffect(() => {
    if (!ready) return;
    const save = () => saveEntry(SCROLL_PREFIX + key, window.scrollY);
    // A cross-document navigation or reload does not unmount the React tree.
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [key, ready]);

  useLayoutEffect(() => {
    if (handledKey.current === key) return;
    if (navigationType !== 'POP') {
      window.scrollTo(0, 0);
    } else {
      if (!ready) return;
      const saved = readEntry(SCROLL_PREFIX + key);
      if (typeof saved === 'number' && Number.isFinite(saved)) window.scrollTo(0, saved);
    }
    handledKey.current = key;
  }, [key, navigationType, ready]);
}
