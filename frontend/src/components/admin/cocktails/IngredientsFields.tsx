import { useState } from 'react';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { CocktailAvailability } from '../../../types';
import { buttonClasses } from '../../ui/buttonClasses';
import Card from '../../ui/Card';
import AvailabilityWarnings from './AvailabilityWarnings';
import IngredientRowFields from './IngredientRowFields';
import NewIngredientField from './NewIngredientField';
import { newIngredientRow, type CocktailFormValues } from './cocktailFormSchema';
import type { RecipeLists } from './recipeLists';

interface IngredientsFieldsProps {
  lists: RecipeLists;
  /** Stock problems of the saved recipe; none for a new cocktail. */
  availability?: CocktailAvailability;
}

export default function IngredientsFields({ lists, availability }: IngredientsFieldsProps) {
  const { t } = useTranslation();
  const { control } = useFormContext<CocktailFormValues>();
  const { fields, append, remove } = useFieldArray({ control, name: 'ingredients' });
  const [showNewIngredient, setShowNewIngredient] = useState(false);

  return (
    <Card>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm text-fg-muted font-medium">{t('cocktails.ingredients')}</h2>
        {/*
          Two different actions: a line of the recipe, the main one, and an ingredient added
          to the catalog, a secondary link so that the two are never mistaken.
        */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-expanded={showNewIngredient}
            onClick={() => setShowNewIngredient(!showNewIngredient)}
            className="text-xs text-fg-muted underline underline-offset-2 hover:text-fg rounded-control"
          >
            {t('cocktails.newCatalogIngredient')}
          </button>
          <button
            type="button"
            onClick={() => append(newIngredientRow(lists.ingredients, lists.units))}
            className={buttonClasses({ variant: 'secondary', size: 'sm' })}
          >
            + {t('cocktails.addIngredient')}
          </button>
        </div>
      </div>

      {showNewIngredient && <NewIngredientField onDone={() => setShowNewIngredient(false)} />}
      <AvailabilityWarnings availability={availability} loading={false} />

      <ul className="space-y-3">
        {fields.map((field, index) => (
          <IngredientRowFields
            key={field.id}
            index={index}
            lists={lists}
            onRemove={() => remove(index)}
          />
        ))}
      </ul>
    </Card>
  );
}
