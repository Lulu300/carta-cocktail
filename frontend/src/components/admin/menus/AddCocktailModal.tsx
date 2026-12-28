import { useTranslation } from 'react-i18next';
import type { Cocktail } from '../../../types';
import { useCocktailsAvailability } from '../../../queries/availability';
import { useCocktails } from '../../../queries/cocktails';
import Modal from '../../ui/Modal';
import Spinner from '../../ui/Spinner';
import { cx, focusRingClasses } from '../../ui/classNames';
import { QueryError } from '../LoadError';
import AvailabilityBadge from '../cocktails/AvailabilityBadge';

interface AddCocktailModalProps {
  open: boolean;
  onClose: () => void;
  /** Cocktails already in the menu, left out of the list. */
  excludedIds: number[];
  onAdd: (cocktail: Cocktail) => void;
}

/** Lists the cocktails that are not in the menu yet, with what guests would get of each; a click adds one. */
export default function AddCocktailModal({
  open,
  onClose,
  excludedIds,
  onAdd,
}: AddCocktailModalProps) {
  const { t } = useTranslation();

  return (
    <Modal open={open} onClose={onClose} title={t('menus.addCocktail')}>
      <CocktailChoices excludedIds={excludedIds} onAdd={onAdd} />
    </Modal>
  );
}

/** Mounted with the modal content: the cocktails load on the first opening only. */
function CocktailChoices({
  excludedIds,
  onAdd,
}: Pick<AddCocktailModalProps, 'excludedIds' | 'onAdd'>) {
  const { t } = useTranslation();
  const cocktailsQuery = useCocktails();
  const availabilityQuery = useCocktailsAvailability();

  if (cocktailsQuery.isPending)
    return (
      <div className="flex justify-center py-4">
        <Spinner />
      </div>
    );
  const choices = cocktailsQuery.data?.filter((cocktail) => !excludedIds.includes(cocktail.id));

  return (
    <>
      <QueryError query={cocktailsQuery} label={t('cocktails.title')} />
      <QueryError query={availabilityQuery} label={t('cocktails.availabilityFilter.label')} />
      {choices?.length === 0 && (
        <p className="text-center py-4 text-fg-muted">{t('common.noResults')}</p>
      )}
      {choices && choices.length > 0 && (
        <ul className="max-h-64 overflow-y-auto space-y-2">
          {choices.map((cocktail) => (
            <li key={cocktail.id}>
              <button
                type="button"
                onClick={() => onAdd(cocktail)}
                className={cx(
                  'w-full text-left px-4 py-3 rounded-control bg-surface-2 hover:bg-line flex items-center justify-between gap-3',
                  focusRingClasses,
                )}
              >
                <span>{cocktail.name}</span>
                <AvailabilityBadge
                  availability={availabilityQuery.data?.[cocktail.id]}
                  loading={availabilityQuery.isFetching}
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
