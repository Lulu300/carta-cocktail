import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import type { Cocktail, CocktailAvailability } from '../../../types';
import { matchesCocktailSearch } from '../../../utils/cocktailSearch';
import { parseTags } from '../../../utils/parseTags';
import {
  matchesAvailabilityFilter,
  readAvailabilityFilter,
  servingsRank,
  withAvailabilityFilter,
  type AvailabilityFilter,
} from './availabilityStatus';

interface TagOption {
  value: string;
  label: string;
}

/** By name, or the most servings first: what can be served tonight, then what to restock. */
export type CocktailSort = 'name' | 'servings';

type Availabilities = Record<number, CocktailAvailability> | undefined;

/** True when the cocktail has one of the selected tags, ignoring case, or when none is selected. */
function matchesTags(cocktail: Cocktail, selectedTags: string[]): boolean {
  if (selectedTags.length === 0) return true;
  const cocktailTags = parseTags(cocktail.tags).map((tag) => tag.toLowerCase());
  return selectedTags.some((tag) => cocktailTags.includes(tag.toLowerCase()));
}

function byName(a: Cocktail, b: Cocktail): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

function sortCocktails(
  cocktails: Cocktail[],
  sort: CocktailSort,
  availabilities: Availabilities,
): Cocktail[] {
  if (sort === 'name') return [...cocktails].sort(byName);
  const rank = (cocktail: Cocktail) => servingsRank(availabilities?.[cocktail.id]);
  return [...cocktails].sort((a, b) => rank(b) - rank(a) || byName(a, b));
}

/**
 * Text search, tag and availability filters, and sort of the admin cocktail list. The
 * availability filter lives in the address (`?availability=`), so that the dashboard can
 * link to the cocktails that can be made (`cocktailsWithAvailabilityPath`).
 */
export function useCocktailFilters(cocktails: Cocktail[], availabilities: Availabilities) {
  const localize = useLocalizedName();
  const [search, setSearch] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const { pathname, search: query } = useLocation();
  const navigate = useNavigate();
  const availabilityFilter = readAvailabilityFilter(query);
  const [sort, setSort] = useState<CocktailSort>('name');

  const tagOptions = useMemo<TagOption[]>(() => {
    const tags = new Set(cocktails.flatMap((cocktail) => parseTags(cocktail.tags)));
    return [...tags].sort().map((tag) => ({ value: tag, label: tag }));
  }, [cocktails]);

  const candidates = useMemo(
    () =>
      cocktails.filter(
        (cocktail) =>
          matchesCocktailSearch(cocktail, search, localize, { includeNotes: true }) &&
          matchesTags(cocktail, selectedTags),
      ),
    [cocktails, search, selectedTags, localize],
  );

  const filteredCocktails = useMemo(
    () =>
      candidates.filter(({ id }) =>
        matchesAvailabilityFilter(availabilities?.[id], availabilityFilter),
      ),
    [candidates, availabilityFilter, availabilities],
  );
  // An older availability response may lack a newly created recipe.
  const missing = ({ id }: Cocktail) => !availabilities?.[id];
  const partialResults = availabilityFilter !== 'all' && candidates.some(missing);
  const partialCounts = cocktails.some(missing);

  const sortedCocktails = useMemo(
    () => sortCocktails(filteredCocktails, sort, availabilities),
    [filteredCocktails, sort, availabilities],
  );

  const setAvailabilityFilter = (filter: AvailabilityFilter) => {
    void navigate({ pathname, search: withAvailabilityFilter(query, filter) }, { replace: true });
  };

  /** Cocktails of the whole list in each availability filter, for the counts of its chips. */
  const countFor = (filter: AvailabilityFilter) =>
    cocktails.filter((cocktail) => matchesAvailabilityFilter(availabilities?.[cocktail.id], filter))
      .length;

  const isFiltered =
    search.trim() !== '' || selectedTags.length > 0 || availabilityFilter !== 'all';

  return {
    search,
    setSearch,
    selectedTags,
    setSelectedTags,
    tagOptions,
    availabilityFilter,
    setAvailabilityFilter,
    countFor,
    partialResults,
    partialCounts,
    sort,
    setSort,
    filteredCocktails,
    sortedCocktails,
    isFiltered,
  };
}
