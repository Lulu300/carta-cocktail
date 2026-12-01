import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import type { Bottle, Category } from '../../../types';
import { readCategoryFilter, withCategoryFilter } from './bottleLinks';
import type { BottleExportFilters } from './ExportMenu';

/** A bottle with its category name in the current language, so the table can sort on it. */
export type ListedBottle = Bottle & { categoryName: string };

/** True for any value when the query is blank. */
function includesText(value: string | null | undefined, query: string): boolean {
  return (value ?? '').toLowerCase().includes(query.trim().toLowerCase());
}

/**
 * Filters of the bottles page: a name search, a category (picked in the list or
 * typed) and a location. Splits what they keep into available and empty bottles.
 *
 * A picked category lives in the address (`?categoryId=`), so that another page can link
 * to the bottles of a category (`bottlesInCategoryPath`). An id that names no category
 * filters nothing once the categories are loaded.
 */
export function useBottleFilters(
  bottles: Bottle[] | undefined,
  categories: Category[] | undefined,
) {
  const localize = useLocalizedName();
  const { pathname, search: query } = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [typedCategory, setTypedCategory] = useState('');
  const [location, setLocation] = useState('');

  const linkedCategoryId = readCategoryFilter(query);
  const linkedCategory = categories?.find((category) => category.id === linkedCategoryId);
  const categoryId = categories === undefined || linkedCategory ? linkedCategoryId : null;
  const categoryText = linkedCategory ? localize(linkedCategory) : typedCategory;

  const listedBottles = useMemo<ListedBottle[]>(
    () =>
      (bottles ?? []).map((bottle) => ({
        ...bottle,
        categoryName: bottle.category ? localize(bottle.category) : '',
      })),
    [bottles, localize],
  );

  const locations = useMemo(
    () =>
      [
        ...new Set(
          listedBottles
            .map((bottle) => bottle.location)
            .filter((value): value is string => !!value),
        ),
      ].sort(),
    [listedBottles],
  );

  const { activeBottles, emptyBottles } = useMemo(() => {
    // A category picked in the list matches by id; a typed one by name.
    const matchesCategory = (bottle: ListedBottle) =>
      categoryId !== null
        ? bottle.categoryId === categoryId
        : includesText(bottle.categoryName, categoryText);
    const matching = listedBottles.filter(
      (bottle) =>
        includesText(bottle.name, search) &&
        matchesCategory(bottle) &&
        includesText(bottle.location, location),
    );
    return {
      activeBottles: matching.filter((bottle) => bottle.remainingPercent > 0),
      emptyBottles: matching.filter((bottle) => bottle.remainingPercent === 0),
    };
  }, [listedBottles, search, categoryId, categoryText, location]);

  const exportFilters: BottleExportFilters = {
    categoryId: categoryId ?? undefined,
    search: search.trim() || undefined,
    location: location.trim() || undefined,
  };

  const setCategory = (text: string, id: number | null) => {
    setTypedCategory(id === null ? text : '');
    if (id !== linkedCategoryId) {
      void navigate({ pathname, search: withCategoryFilter(query, id) }, { replace: true });
    }
  };

  const isFiltered =
    categoryId !== null || [search, categoryText, location].some((value) => value.trim() !== '');

  return {
    search,
    setSearch,
    categoryText,
    categoryId,
    setCategory,
    location,
    setLocation,
    locations,
    activeBottles,
    emptyBottles,
    exportFilters,
    isFiltered,
  };
}
