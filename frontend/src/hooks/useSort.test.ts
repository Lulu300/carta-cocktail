import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import i18n from '../i18n';
import { useSort } from './useSort';

interface Row {
  name: string;
  stock: number | null;
  isOpen: boolean;
  category?: { name: string };
}

const rows: Row[] = [
  { name: 'vodka', stock: 3, isOpen: false, category: { name: 'Spirit' } },
  { name: 'Absinthe', stock: null, isOpen: true, category: { name: 'liqueur' } },
  { name: 'Gin', stock: 10, isOpen: true },
];

function names(items: Row[]): string[] {
  return items.map((row) => row.name);
}

describe('useSort', () => {
  it('uses the active language, keeping ties and missing values stable in both directions', async () => {
    // Swedish places Ä after Z. Both languages of the app place it with A.
    const language = vi.spyOn(navigator, 'language', 'get').mockReturnValue('sv-SE');
    const collator = vi.spyOn(Intl, 'Collator');
    onTestFinished(() => {
      language.mockRestore();
      collator.mockRestore();
    });
    const items = ['Z', null, 'Ä', 'a', undefined].map((name, id) => ({ id, name }));
    const { result } = renderHook(() => useSort(items, 'name'));
    const ids = () => result.current.sortedItems.map((item) => item.id);
    expect(ids()).toEqual([2, 3, 0, 1, 4]);
    expect(collator).toHaveBeenCalledWith('en', { sensitivity: 'base' });
    await act(() => i18n.changeLanguage('fr'));
    expect(collator).toHaveBeenCalledWith('fr', { sensitivity: 'base' });
    act(() => result.current.toggleSort('name'));
    expect(ids()).toEqual([0, 2, 3, 1, 4]);
  });

  it('keeps the original order until a column is chosen', () => {
    const { result } = renderHook(() => useSort(rows));

    expect(result.current.sortKey).toBeNull();
    expect(result.current.sortedItems).toBe(rows);
  });

  it('sorts text without minding the case, then reverses on a second toggle', () => {
    const { result } = renderHook(() => useSort(rows));

    act(() => result.current.toggleSort('name'));
    expect(names(result.current.sortedItems)).toEqual(['Absinthe', 'Gin', 'vodka']);
    expect(result.current.sortDirection).toBe('asc');

    act(() => result.current.toggleSort('name'));
    expect(names(result.current.sortedItems)).toEqual(['vodka', 'Gin', 'Absinthe']);
    expect(result.current.sortDirection).toBe('desc');
  });

  it('sorts numbers as numbers and always puts empty values last', () => {
    const { result } = renderHook(() => useSort(rows, 'stock'));
    expect(names(result.current.sortedItems)).toEqual(['vodka', 'Gin', 'Absinthe']);

    act(() => result.current.toggleSort('stock'));
    expect(names(result.current.sortedItems)).toEqual(['Gin', 'vodka', 'Absinthe']);
  });

  it('puts true before false, and starts a new column in ascending order', () => {
    const { result } = renderHook(() => useSort(rows, 'name', 'desc'));

    act(() => result.current.toggleSort('isOpen'));

    expect(result.current.sortDirection).toBe('asc');
    expect(result.current.sortedItems.map((row) => row.isOpen)).toEqual([true, true, false]);
  });

  it('sorts on a nested path, rows without the value last', () => {
    const { result } = renderHook(() => useSort(rows, 'category.name'));

    expect(names(result.current.sortedItems)).toEqual(['Absinthe', 'vodka', 'Gin']);
  });

  it('goes back to the original order on reset', () => {
    const { result } = renderHook(() => useSort(rows, 'name', 'desc'));

    act(() => result.current.resetSort());

    expect(result.current.sortKey).toBeNull();
    expect(result.current.sortDirection).toBe('asc');
    expect(result.current.sortedItems).toBe(rows);
  });
});
