import type { Cocktail, CocktailAvailability } from '../../../types';

/** Problems of each kind a cocktail of the list names: enough to recognise them, its page lists the rest. */
export const LISTED_WARNINGS = 2;

/** Props shared by the grid card and the list row of a cocktail. */
export interface CocktailItemProps {
  cocktail: Cocktail;
  availability?: CocktailAvailability;
  availabilityLoading: boolean;
  selectionMode: boolean;
  isSelected: boolean;
  onToggle: (id: number) => void;
  onDelete: (cocktail: Cocktail) => void;
}
