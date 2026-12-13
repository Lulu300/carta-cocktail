import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const SCROLL_PREFIX = 'carta:scroll:';
const SEARCH_PREFIX = 'carta:menu-search:';

interface MenuSearch {
  menuId: number;
  query: string;
}

type EntryValue = number | MenuSearch | null;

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

// React Router reuses "default" for every fresh document (pasted link, QR
// code). A reload keeps the same entry. Pushed entries already have unique
// keys in history.state, so their searches and positions stay valid.
const DOCUMENT_START_KEY = 'default';

function isReload(): boolean {
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return navigation?.type === 'reload';
}

export function forgetStaleEntry() {
  if (isReload()) return;
  saveEntry(SCROLL_PREFIX + DOCUMENT_START_KEY, null);
  saveEntry(SEARCH_PREFIX + DOCUMENT_START_KEY, null);
}

// Once per page load, when this module is evaluated.
forgetStaleEntry();

/**
 * MenuContent remounts per entry. Seed the first render so useDeferredValue
 * already filters the menu before the layout effect restores the position.
 */
export function useMenuSearch(menuId: number) {
  const { key } = useLocation();
  const storageKey = SEARCH_PREFIX + key;
  const [query, setQuery] = useState(() => {
    const saved = readEntry(storageKey) as MenuSearch | null;
    return saved?.menuId === menuId && typeof saved.query === 'string' ? saved.query : '';
  });

  function changeQuery(value: string) {
    setQuery(value);
    saveEntry(storageKey, value ? { menuId, query: value } : null);
  }

  return [query, changeQuery] as const;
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
  useLayoutEffect(() => () => saveEntry(SCROLL_PREFIX + key, window.scrollY), [key]);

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
