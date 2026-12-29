import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useConfirm } from '../../../contexts/ConfirmContext';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import { useEntityMutation } from '../../../queries/crud';
import { qk } from '../../../queries/keys';
import { ingredients as ingredientsApi } from '../../../services/api';
import type {
  BulkAvailabilityInput,
  BulkAvailabilityResponse,
  IngredientAvailabilityImpact,
  IngredientListItem,
} from '../../../types';
import { toast } from '../../ui/ToastStore';

// Shortages also list recipes in availability order, even when bottle levels stay the same.
const REFRESHED_KEYS = [qk.ingredients, qk.availability, qk.shortages];

// Long enough to read the toast and reach its "Undo" button.
export const UNDO_TOAST_DURATION_MS = 10_000;

/** i18n keys of "All available" and "All unavailable", by the state they ask for. */
const BULK_TEXTS = {
  available: {
    nothing: 'ingredients.bulk.available.nothing',
    title: 'ingredients.bulk.available.title',
    cocktails: 'ingredients.bulk.available.cocktails',
    confirm: 'ingredients.bulk.available.confirm',
    done: 'ingredients.bulk.available.done',
  },
  unavailable: {
    nothing: 'ingredients.bulk.unavailable.nothing',
    title: 'ingredients.bulk.unavailable.title',
    cocktails: 'ingredients.bulk.unavailable.cocktails',
    confirm: 'ingredients.bulk.unavailable.confirm',
    done: 'ingredients.bulk.unavailable.done',
  },
};

/** What switching one ingredient did to the cocktails, e.g. "Lime unavailable: 3 cocktails become unavailable." */
function describeSwitch(
  t: TFunction,
  name: string,
  available: boolean,
  impact: IngredientAvailabilityImpact,
): string {
  const count = impact.cocktails.length;
  if (available) {
    return count > 0
      ? t('ingredients.switchedOn', { name, count })
      : t('ingredients.switchedOnNoEffect', { name });
  }
  return count > 0
    ? t('ingredients.switchedOff', { name, count })
    : t('ingredients.switchedOffNoEffect', { name });
}

function cocktailNames(impact: IngredientAvailabilityImpact): string {
  return impact.cocktails.map((cocktail) => cocktail.name).join(' · ');
}

/**
 * The availability switches of the ingredients page. Each one says what it does
 * to the cocktails: a single switch afterwards, in a toast; "All available" and
 * "All unavailable" before, in a confirmation that counts the ingredients and
 * the cocktails, then offer to undo, switching back only what they changed.
 */
export function useIngredientAvailability() {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const localize = useLocalizedName();

  const toggle = useEntityMutation<IngredientListItem, IngredientAvailabilityImpact>({
    // The preview runs first: once the switch is saved, it would find nothing left to change.
    mutationFn: async (ingredient) => {
      const available = !ingredient.isAvailable;
      const impact = await ingredientsApi.availabilityImpact(available, [ingredient.id]);
      await ingredientsApi.update(ingredient.id, { isAvailable: available });
      return impact;
    },
    invalidates: REFRESHED_KEYS,
  });

  const setMany = useEntityMutation<BulkAvailabilityInput, BulkAvailabilityResponse>({
    mutationFn: (input) => ingredientsApi.bulkAvailability(input),
    invalidates: REFRESHED_KEYS,
  });

  const toggleOne = (ingredient: IngredientListItem) => {
    toggle.mutate(ingredient, {
      onSuccess: (impact) => {
        toast.info(describeSwitch(t, localize(ingredient), !ingredient.isAvailable, impact));
      },
    });
  };

  const undo = (ids: number[], available: boolean) => {
    setMany.mutate(
      { available: !available, ids },
      { onSuccess: () => toast.success(t('ingredients.bulk.undone')) },
    );
  };

  const setAll = async (available: boolean) => {
    const texts = BULK_TEXTS[available ? 'available' : 'unavailable'];
    let impact: IngredientAvailabilityImpact;
    try {
      impact = await ingredientsApi.availabilityImpact(available);
    } catch (error) {
      toast.error(error);
      return;
    }

    const ingredientCount = impact.ingredientIds.length;
    if (ingredientCount === 0) {
      toast.info(t(texts.nothing));
      return;
    }
    const cocktailCount = impact.cocktails.length;
    const confirmed = await confirm({
      title: t(texts.title, { count: ingredientCount }),
      message:
        cocktailCount > 0
          ? t(texts.cocktails, { count: cocktailCount })
          : t('ingredients.bulk.noCocktailChanges'),
      details: cocktailCount > 0 ? cocktailNames(impact) : undefined,
      confirmLabel: t(texts.confirm, { count: ingredientCount }),
      tone: available ? 'default' : 'danger',
    });
    if (!confirmed) return;

    // The ids confirmed, not "all": an ingredient switched meanwhile stays as it is.
    setMany.mutate(
      { available, ids: impact.ingredientIds },
      {
        onSuccess: ({ ids }) => {
          toast.success(t(texts.done, { count: ids.length }), {
            duration: UNDO_TOAST_DURATION_MS,
            action: { label: t('ingredients.bulk.undo'), onClick: () => undo(ids, available) },
          });
        },
      },
    );
  };

  return { toggleOne, setAll, isSettingAll: setMany.isPending };
}
