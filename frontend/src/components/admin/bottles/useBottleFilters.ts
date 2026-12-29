import { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import { useTextCompare } from '../../../hooks/useSort';
import type { Bottle, Category } from '../../../types';
import { foldSearchText } from '../../../utils/foldSearchText';
import { readCategoryFilter, useReplaceBottleQuery, withCategoryFilter } from './bottleLinks';

/** A bottle with its category name in the current language, so the table can sort on it. */
export type ListedBottle = Bottle & { categoryName: string };

/** Fold the query once, and skip the work on rows when the filter is blank. */
function textFilter(query: string) {
  const text = foldSearchText(query.trim());
  return (value: string | null | undefined) => !text || foldSearchText(value ?? '').includes(text);
}

/**
 * Filters of the bottles page: a name search, a category (picked in the list or
 * typed) and a location. Splits what they keep into available and empty bottles.
 *
 * A picked category lives in the address (`?categoryId=`), so that another page can link
 * to the bottles of a category (`bottlesInCategoryPath`). An id that names no category
 * filters nothing once the categories are loaded, unless it named one before: the category was
 * deleted since, and the page must not show the whole stock in its place.
 */
export function useBottleFilters(
  bottles: Bottle[] | undefined,
  loadedCategories: Category[] | undefined,
) {
  const localize = useLocalizedName();
  const compareText = useTextCompare();
  const { search: query } = useLocation();
  const replaceQuery = useReplaceBottleQuery();
  const [search, setSearch] = useState('');
  const [typedCategory, setTypedCategory] = useState('');
  const [location, setLocation] = useState('');

  const linkedCategoryId = readCategoryFilter(query);
  // Named as in the rows: a refused export reads the bottles again, but not the categories
  const categories = useMemo(() => {
    const listed = new Map(bottles?.map(({ category }) => [category?.id, category]));
    return loadedCategories?.map((category) => listed.get(category.id) ?? category);
  }, [bottles, loadedCategories]);
  const foundCategory = categories?.find((category) => category.id === linkedCategoryId);
  const [lastFoundCategory, setLastFoundCategory] = useState(foundCategory);
  if (foundCategory && foundCategory !== lastFoundCategory) setLastFoundCategory(foundCategory);
  const linkedCategory =
    foundCategory ?? (lastFoundCategory?.id === linkedCategoryId ? lastFoundCategory : undefined);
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
      ].sort(compareText),
    [listedBottles, compareText],
  );

  const { activeBottles, emptyBottles } = useMemo(() => {
    const matchesName = textFilter(search);
    const matchesLocation = textFilter(location);
    const matchesCategoryName = textFilter(categoryText);
    // A category picked in the list matches by id; a typed one by name.
    const matchesCategory = (bottle: ListedBottle) =>
      categoryId !== null
        ? bottle.categoryId === categoryId
        : matchesCategoryName(bottle.categoryName);
    const matching = listedBottles.filter(
      (bottle) =>
        matchesName(bottle.name) && matchesCategory(bottle) && matchesLocation(bottle.location),
    );
    return {
      activeBottles: matching.filter((bottle) => bottle.remainingPercent > 0),
      emptyBottles: matching.filter((bottle) => bottle.remainingPercent === 0),
    };
  }, [listedBottles, search, categoryId, categoryText, location]);

  const setCategory = (text: string, id: number | null) => {
    setTypedCategory(id === null ? text : '');
    if (id !== linkedCategoryId) {
      replaceQuery(withCategoryFilter(query, id));
    }
  };

  const isFiltered =
    categoryId !== null || [search, categoryText, location].some((value) => value.trim() !== '');

  return {
    categories,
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
    isFiltered,
  };
}
