import { Link } from 'react-router-dom';
import type { CocktailAvailability } from '../../../types';
import AvailabilityBadge from '../cocktails/AvailabilityBadge';
import AvailabilityWarnings from '../cocktails/AvailabilityWarnings';
import { LISTED_WARNINGS } from '../cocktails/cocktailItem';

interface MenuCocktailLabelProps {
  cocktailId: number;
  name: string;
  availability?: CocktailAvailability;
  availabilityLoading: boolean;
}

/**
 * A cocktail of the menu editor: its name, a link to its recipe, and what guests get
 * of it (the badge and warnings of the cocktail list), so the admin sees on the menu
 * what the guests will see.
 */
export default function MenuCocktailLabel({
  cocktailId,
  name,
  availability,
  availabilityLoading,
}: MenuCocktailLabelProps) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to={`/admin/cocktails/${cocktailId}`}
          className="font-medium underline-offset-4 hover:underline rounded-control"
        >
          {name}
        </Link>
        <AvailabilityBadge availability={availability} loading={availabilityLoading} />
      </div>
      <div className="mt-2 empty:hidden">
        <AvailabilityWarnings
          availability={availability}
          loading={availabilityLoading}
          maxListed={LISTED_WARNINGS}
        />
      </div>
    </>
  );
}
