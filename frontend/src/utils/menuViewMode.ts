/**
 * How a guest sees the cocktails of a public menu: photo cards or compact rows.
 * Only a mode picked with the toggle is stored; otherwise the screen width decides.
 */

export type MenuViewMode = 'grid' | 'list';

export const VIEW_MODE_STORAGE_KEY = 'menuViewMode';

// Below Tailwind's `sm` breakpoint (40rem) a photo card fills the screen: rows show five
// cocktails at once. `not all and` keeps the query readable by Safari 16 (no range syntax).
const NARROW_SCREEN_QUERY = 'not all and (min-width: 40rem)';

function isViewMode(value: unknown): value is MenuViewMode {
  return value === 'grid' || value === 'list';
}

function readStoredViewMode(): MenuViewMode | null {
  try {
    const stored = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    return isViewMode(stored) ? stored : null;
  } catch {
    // Site data blocked: no choice was kept.
    return null;
  }
}

/** The mode the guest picked before, otherwise rows on a phone and cards on a wider screen. */
export function initialViewMode(): MenuViewMode {
  const stored = readStoredViewMode();
  if (stored) return stored;
  return window.matchMedia(NARROW_SCREEN_QUERY).matches ? 'list' : 'grid';
}

/** Keeps the mode picked with the toggle, for this menu and the next ones. */
export function storeViewModeChoice(mode: MenuViewMode): void {
  try {
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Site data blocked: the choice lasts until the page is closed.
  }
}
