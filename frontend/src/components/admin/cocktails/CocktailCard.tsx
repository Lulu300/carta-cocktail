import { cx } from '../../ui/classNames';
import AvailabilityBadge from './AvailabilityBadge';
import AvailabilityWarnings from './AvailabilityWarnings';
import CocktailActions from './CocktailActions';
import CocktailThumbnail from './CocktailThumbnail';
import SelectionCheckbox from './SelectionCheckbox';
import TagList from './TagList';
import { LISTED_WARNINGS, type CocktailItemProps } from './cocktailItem';

/** A cocktail in the grid view. In selection mode, a click anywhere on the card toggles it. */
export default function CocktailCard({
  cocktail,
  availability,
  availabilityLoading,
  selectionMode,
  isSelected,
  onToggle,
  onDelete,
}: CocktailItemProps) {
  return (
    <div
      className={cx(
        'flex flex-col bg-surface border rounded-card overflow-hidden transition-colors',
        !selectionMode && 'border-line hover:border-line-strong',
        selectionMode &&
          (isSelected
            ? 'border-accent ring-1 ring-accent/30'
            : 'border-line hover:border-line-strong cursor-pointer'),
      )}
      onClick={selectionMode ? () => onToggle(cocktail.id) : undefined}
    >
      <CocktailThumbnail cocktail={cocktail} variant="cover">
        {selectionMode && (
          <SelectionCheckbox
            name={cocktail.name}
            checked={isSelected}
            onToggle={() => onToggle(cocktail.id)}
            className="absolute top-2.5 right-2.5 z-10"
          />
        )}
        {availability && !availabilityLoading && (
          <div className="absolute top-2.5 left-2.5">
            <AvailabilityBadge availability={availability} loading={availabilityLoading} onMedia />
          </div>
        )}
      </CocktailThumbnail>
      <div className="flex flex-col gap-1.5 px-4 pt-3.5 pb-2">
        <h2 className="text-base font-semibold [overflow-wrap:anywhere]">{cocktail.name}</h2>
        {cocktail.description && (
          <p className="text-meta text-fg-muted line-clamp-2">{cocktail.description}</p>
        )}
        <TagList tags={cocktail.tags} />
        <AvailabilityWarnings
          availability={availability}
          loading={availabilityLoading}
          maxListed={LISTED_WARNINGS}
        />
      </div>
      {!selectionMode && (
        <CocktailActions
          cocktail={cocktail}
          onDelete={onDelete}
          className="mt-auto justify-end px-2 pt-1 pb-2 border-t border-line"
        />
      )}
    </div>
  );
}
