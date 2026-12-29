import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

type SortDirection = 'asc' | 'desc';

interface UseSortResult<T> {
  sortedItems: T[];
  sortKey: string | null;
  sortDirection: SortDirection;
  toggleSort: (key: string) => void;
  resetSort: () => void;
}

export function useTextCompare() {
  const { i18n } = useTranslation();
  return useMemo(
    () => new Intl.Collator(i18n.language, { sensitivity: 'base' }).compare,
    [i18n.language],
  );
}

export function useSort<T>(
  items: T[],
  defaultKey?: string,
  defaultDirection: SortDirection = 'asc',
  labels?: Record<string, (item: T) => string>,
): UseSortResult<T> {
  const [sortKey, setSortKey] = useState<string | null>(defaultKey ?? null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(defaultDirection);
  const compareText = useTextCompare();
  const label = sortKey ? labels?.[sortKey] : undefined;

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDirection('asc');
    }
  };

  const resetSort = () => {
    setSortKey(null);
    setSortDirection('asc');
  };

  const sortedItems = useMemo(() => {
    if (!sortKey) return items;

    const value = label ?? ((item: T) => getNestedValue(item, sortKey));
    return [...items].sort((a, b) => {
      const aVal = value(a);
      const bVal = value(b);

      if (aVal == null && bVal == null) return 0;
      if (aVal == null) return 1;
      if (bVal == null) return -1;

      let cmp: number;
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        cmp = aVal - bVal;
      } else if (typeof aVal === 'boolean' && typeof bVal === 'boolean') {
        cmp = aVal === bVal ? 0 : aVal ? -1 : 1;
      } else {
        cmp = compareText(String(aVal), String(bVal));
      }

      return sortDirection === 'asc' ? cmp : -cmp;
    });
  }, [items, sortKey, sortDirection, compareText, label]);

  return { sortedItems, sortKey, sortDirection, toggleSort, resetSort };
}

function getNestedValue(obj: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((acc, key) => (acc as Record<string, unknown>)?.[key], obj);
}
