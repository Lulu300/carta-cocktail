import { afterEach, describe, expect, it, vi } from 'vitest';
import { VIEW_MODE_STORAGE_KEY, initialViewMode, storeViewModeChoice } from './menuViewMode';

/** The next width check answers like a phone (narrower than sm) or a wider screen. */
function screenIsNarrow(narrow: boolean) {
  vi.mocked(window.matchMedia).mockReturnValueOnce({ matches: narrow } as MediaQueryList);
}

/** Makes the next call of the localStorage mock throw, as a browser that blocks site data. */
function blockStorageOnce(method: 'getItem' | 'setItem') {
  vi.mocked(localStorage[method]).mockImplementationOnce(() => {
    throw new DOMException('blocked', 'SecurityError');
  });
}

afterEach(() => {
  vi.mocked(window.matchMedia).mockClear();
});

describe('initialViewMode', () => {
  it('shows rows on a phone and cards on a wider screen', () => {
    screenIsNarrow(true);
    expect(initialViewMode()).toBe('list');
    screenIsNarrow(false);
    expect(initialViewMode()).toBe('grid');
  });

  it('keeps the mode the guest picked, whatever the width', () => {
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, 'list');

    expect(initialViewMode()).toBe('list');
    expect(window.matchMedia).not.toHaveBeenCalled();
  });

  it('ignores a stored value that is no mode', () => {
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, 'mosaic');
    screenIsNarrow(false);

    expect(initialViewMode()).toBe('grid');
  });

  it('falls back to the width when site data is blocked', () => {
    blockStorageOnce('getItem');
    screenIsNarrow(true);

    expect(initialViewMode()).toBe('list');
  });
});

describe('storeViewModeChoice', () => {
  it('stores the picked mode', () => {
    storeViewModeChoice('grid');
    expect(localStorage.getItem(VIEW_MODE_STORAGE_KEY)).toBe('grid');
  });

  it('does not throw when site data is blocked', () => {
    blockStorageOnce('setItem');
    expect(() => storeViewModeChoice('list')).not.toThrow();
  });
});
