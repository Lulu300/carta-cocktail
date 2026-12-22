import { useState } from 'react';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import type { Shortage } from '../../../types';
import { missingBottles, suggestedBottles } from './missingBottles';

/** What the admin changed on a line. The rest follows the stock when it is refreshed. */
interface LineChoice {
  selected?: boolean;
  /** As typed, so that a field being edited can be empty or invalid. */
  quantity?: string;
}

/** Keyed by category id. */
type LineChoices = ReadonlyMap<number, LineChoice>;

export interface ShoppingListLine {
  categoryId: number;
  name: string;
  missing: number;
  suggested: number;
  selected: boolean;
  quantity: string;
  isValid: boolean;
}

function isValidQuantity(quantity: string): boolean {
  return /^\d+$/.test(quantity) && Number(quantity) >= 1 && Number.isSafeInteger(Number(quantity));
}

function keepListed(choices: LineChoices, shortages: Shortage[]): LineChoices {
  const listedIds = new Set(shortages.map(({ category }) => category.id));
  return new Map([...choices].filter(([categoryId]) => listedIds.has(categoryId)));
}

/** One line per short category, all selected at first, with the suggested quantity to buy. */
export function useShoppingList(shortages: Shortage[]) {
  const localize = useLocalizedName();
  const [choices, setChoices] = useState<LineChoices>(new Map());
  const [knownShortages, setKnownShortages] = useState(shortages);

  // A category that left the shortages starts afresh if it comes back: its old choice is about
  // a past need.
  if (shortages !== knownShortages) {
    setKnownShortages(shortages);
    setChoices(keepListed(choices, shortages));
  }

  const lines = shortages.map(({ category, totalPercent }): ShoppingListLine => {
    const suggested = suggestedBottles(category.desiredStock, totalPercent);
    const choice = choices.get(category.id);
    const quantity = choice?.quantity ?? String(suggested);
    return {
      categoryId: category.id,
      name: localize(category),
      missing: missingBottles(category.desiredStock, totalPercent),
      suggested,
      selected: choice?.selected ?? true,
      quantity,
      isValid: isValidQuantity(quantity),
    };
  });

  const changeLine = (categoryId: number, change: LineChoice) => {
    setChoices((current) =>
      new Map(current).set(categoryId, { ...current.get(categoryId), ...change }),
    );
  };

  return { lines, changeLine };
}
