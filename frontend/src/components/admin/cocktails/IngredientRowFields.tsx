import { useId, useLayoutEffect, useRef, useSyncExternalStore, type ChangeEvent } from 'react';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import { useBottleDeletions } from '../../../queries/bottles';
import IconButton from '../../ui/IconButton';
import Input from '../../ui/Input';
import Select from '../../ui/Select';
import { SOURCE_KEYS, SOURCE_TYPES, type Bottle, type SourceType } from '../../../types';
import { isKeptStoredDefect, isSourceType, type CocktailFormValues } from './cocktailFormSchema';
import { hasStock, type RecipeLists } from './recipeLists';
import { useErrorText } from './useErrorText';

const SOURCE_LABEL_KEYS: Record<SourceType, string> = {
  BOTTLE: 'cocktails.specificBottle',
  CATEGORY: 'cocktails.categoryType',
  INGREDIENT: 'cocktails.freeIngredient',
};

// A short label fits the select; what the source means is said under the row.
const SOURCE_HELP_KEYS: Record<SourceType, string> = {
  BOTTLE: 'cocktails.sourceHelp.BOTTLE',
  CATEGORY: 'cocktails.sourceHelp.CATEGORY',
  INGREDIENT: 'cocktails.sourceHelp.INGREDIENT',
};

const CONTROL_CLASSES = 'min-w-0 px-2 py-1.5 text-sm';

/** What the preferred bottles say: their effect, or why the category has none to tick. */
function preferredHelpKey(bottlesInCategory: number, tickableBottles: number): string {
  if (tickableBottles > 0) return 'cocktails.preferredBottlesHelp';
  // Agrees with the "empty bottle" warning of the line, where "no bottle" would contradict it.
  return bottlesInCategory > 0 ? 'cocktails.allBottlesEmpty' : 'cocktails.noBottleInCategory';
}

/** The empty option of a select holds null, any other option its numeric id. */
function toId(value: unknown): number | null {
  return value === '' || value == null ? null : Number(value);
}

interface SourceOption {
  id: number;
  label: string;
}

type Localize = ReturnType<typeof useLocalizedName>;

function sourceOptions(
  sourceType: SourceType,
  lists: RecipeLists,
  localize: Localize,
  selectedBottleId: number | null,
): SourceOption[] {
  switch (sourceType) {
    case 'BOTTLE':
      // An empty bottle is only listed when the recipe already uses it.
      return lists.bottles
        .filter((bottle) => hasStock(bottle) || bottle.id === selectedBottleId)
        .map((bottle) => ({
          id: bottle.id,
          label: `${bottle.name} (${bottle.category ? localize(bottle.category) : ''})`,
        }));
    case 'CATEGORY':
      return lists.categories.map((category) => ({ id: category.id, label: localize(category) }));
    case 'INGREDIENT':
      return lists.ingredients.map((ingredient) => ({
        id: ingredient.id,
        label: localize(ingredient),
      }));
  }
}

/**
 * Unticking a box may remove it from the page while it shows the focus. As when a toast closes
 * (Toaster), the focus moves before that, or it would fall back to the body: to the next box,
 * else the previous one, else the unit of the line. The delete button is nearer than the unit,
 * but a second press of Space would remove the line.
 */
function moveFocusOffBox(
  { target: box, nativeEvent }: ChangeEvent<HTMLInputElement>,
  unitName: string,
) {
  // focus() may scroll the page, which a click or a tap must not do. A box reached with Tab still
  // matches :focus-visible when it is clicked, but the click then has a positive count (`detail`).
  // No count, or zero, does not prove that the keyboard was used: :focus-visible alone decides.
  const hasClickCount = nativeEvent instanceof UIEvent && nativeEvent.detail > 0;
  if (hasClickCount || !box.matches(':focus-visible')) return;
  focusNeighbour(box, unitName);
}

function focusNeighbour(box: HTMLInputElement, unitName: string, excluded?: ReadonlySet<number>) {
  // Two confirmations can precede the same render. Skip neighbours about to disappear too.
  const inputs = box.closest('fieldset')?.querySelectorAll<HTMLInputElement>('input') ?? [];
  const boxes = [...inputs].filter((input) => input === box || !excluded?.has(Number(input.value)));
  const index = boxes.indexOf(box);
  // Not setFocus of React Hook Form: it waits for a timeout, once the box is gone.
  const target = boxes[index + 1] ?? boxes[index - 1] ?? box.form?.elements.namedItem(unitName);
  if (target instanceof HTMLElement) target.focus();
}

interface IngredientRowFieldsProps {
  index: number;
  lists: RecipeLists;
  onRemove: () => void;
}

/** One recipe line: its source, the bottle, category or ingredient, the quantity and the unit. */
export default function IngredientRowFields({ index, lists, onRemove }: IngredientRowFieldsProps) {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const errorText = useErrorText();
  const errorId = useId();
  const helpId = useId();
  const preferredHelpId = useId();
  const {
    control,
    getValues,
    register,
    setValue,
    formState: { errors },
  } = useFormContext<CocktailFormValues>();
  const path = `ingredients.${index}` as const;
  const deletions = useBottleDeletions();
  const excluded = useSyncExternalStore(deletions.subscribe, deletions.getSnapshot);
  const preferences = useRef<HTMLFieldSetElement>(null);
  useLayoutEffect(
    () =>
      deletions.subscribe((id) => {
        const active = document.activeElement;
        if (
          active instanceof HTMLInputElement &&
          preferences.current?.contains(active) &&
          Number(active.value) === id
        )
          focusNeighbour(active, `${path}.unitId`, deletions.getSnapshot());
      }),
    [deletions, path],
  );
  const row = useWatch({ control, name: path });
  const { sourceType, categoryId, bottleId } = row;
  const isKnownSource = isSourceType(sourceType);
  const sourceKey = SOURCE_KEYS[sourceType];

  const rowErrors = errors.ingredients?.[index];
  const sourceTypeError = errorText(rowErrors?.sourceType);
  const sourceError = errorText(rowErrors?.[sourceKey]);
  const quantityError = errorText(rowErrors?.quantity);
  const unitError = errorText(rowErrors?.unitId);
  const messages = [sourceTypeError, sourceError, quantityError, unitError].filter(Boolean);
  const invalidProps = (error: string | undefined) =>
    error ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};

  // Marked dirty, so a refetch of the cocktail (keepDirtyValues) never brings the old values back.
  const dirty = { shouldDirty: true };
  const clearPreferredBottles = () => setValue(`${path}.preferredBottleIds`, [], dirty);
  // Ids picked for the previous source would point to the wrong table.
  const resetSource = () => {
    setValue(`${path}.bottleId`, null, dirty);
    setValue(`${path}.categoryId`, null, dirty);
    setValue(`${path}.ingredientId`, null, dirty);
    clearPreferredBottles();
  };

  return (
    <li className="bg-surface-2 rounded-control p-3 space-y-2">
      <div className="grid gap-2 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.6fr)_5.5rem_5.5rem_auto] md:items-center">
        <Select
          aria-label={t('cocktails.sourceType')}
          aria-invalid={sourceTypeError ? true : undefined}
          aria-describedby={sourceTypeError ? `${errorId} ${helpId}` : helpId}
          className={CONTROL_CLASSES}
          {...register(`${path}.sourceType`, { onChange: resetSource })}
        >
          {!isKnownSource && (
            <option value={sourceType}>
              {t('cocktails.unknownSourceType', { type: sourceType })}
            </option>
          )}
          {SOURCE_TYPES.map((type) => (
            <option key={type} value={type}>
              {t(SOURCE_LABEL_KEYS[type])}
            </option>
          ))}
        </Select>

        {isKnownSource ? (
          <Select
            // A new select for each source: it registers the id of that source.
            key={sourceType}
            aria-label={t(SOURCE_LABEL_KEYS[sourceType])}
            className={CONTROL_CLASSES}
            {...invalidProps(sourceError)}
            {...register(`${path}.${sourceKey}`, {
              setValueAs: toId,
              onChange: sourceType === 'CATEGORY' ? clearPreferredBottles : undefined,
            })}
          >
            <option value="">{t('cocktails.choose')}</option>
            {sourceOptions(sourceType, lists, localize, bottleId).map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        ) : (
          // Keeps the columns in place: which items to list depends on the source
          <span aria-hidden="true" className="hidden md:block" />
        )}

        <Input
          type="number"
          step="0.1"
          min="0"
          aria-label={t('cocktails.quantity')}
          placeholder={t('cocktails.quantity')}
          className={CONTROL_CLASSES}
          {...invalidProps(quantityError)}
          {...register(`${path}.quantity`, { valueAsNumber: true })}
        />

        <Select
          aria-label={t('cocktails.unit')}
          className={CONTROL_CLASSES}
          {...invalidProps(unitError)}
          {...register(`${path}.unitId`, { setValueAs: toId })}
        >
          <option value="">{t('cocktails.choose')}</option>
          {lists.units.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.abbreviation}
            </option>
          ))}
        </Select>

        <IconButton
          icon="close"
          label={t('common.delete')}
          variant="danger"
          className="justify-self-end"
          onClick={onRemove}
        />
      </div>

      <p id={helpId} className="text-xs text-fg-muted">
        {t(isKnownSource ? SOURCE_HELP_KEYS[sourceType] : 'cocktails.sourceHelp.unknown')}
      </p>
      {messages.length > 0 && (
        <p id={errorId} className="text-xs text-danger">
          {t('cocktails.incompleteLine', { problems: messages.join(' · ') })}
        </p>
      )}
      {isKeptStoredDefect(row) && (
        <p className="text-xs text-warning">{t('cocktails.storedDefect')}</p>
      )}

      {sourceType === 'CATEGORY' && categoryId != null && (
        <Controller
          control={control}
          name={`${path}.preferredBottleIds`}
          render={({ field }) => {
            const choices = excluded.size
              ? lists.bottles.filter((bottle) => !excluded.has(bottle.id))
              : lists.bottles;
            const categoryBottles = choices.filter((bottle) => bottle.categoryId === categoryId);
            // A preferred bottle stays listed when it is empty or was moved to another category,
            // so it can be unticked. No other bottle of another category is offered.
            const isMoved = (bottle: Bottle) => bottle.categoryId !== categoryId;
            const isOffered = (bottle: Bottle) => !isMoved(bottle) && hasStock(bottle);
            const listedBottles = choices.filter(
              (bottle) => field.value.includes(bottle.id) || isOffered(bottle),
            );
            const movedCount = listedBottles.filter(isMoved).length;
            return (
              <fieldset ref={preferences} className="pl-2" aria-describedby={preferredHelpId}>
                <legend className="text-xs text-fg-muted">{t('cocktails.preferredBottles')}</legend>
                <p id={preferredHelpId} className="text-xs text-fg-muted mb-1">
                  {t(preferredHelpKey(categoryBottles.length, listedBottles.length - movedCount))}
                  {movedCount > 0 && ` ${t('cocktails.movedBottlesHelp')}`}
                </p>
                <div className="flex flex-wrap gap-2">
                  {listedBottles.map((bottle) => (
                    <label key={bottle.id} className="flex items-center gap-1 text-xs text-fg">
                      <input
                        type="checkbox"
                        value={bottle.id}
                        checked={field.value.includes(bottle.id)}
                        onChange={(event) => {
                          // A delayed event can still hold the previous field and stock.
                          const current = getValues(field.name);
                          if (event.target.checked) {
                            const latest = deletions.currentChoice(bottle.id);
                            if (!latest || !isOffered(latest) || current.includes(bottle.id))
                              return;
                            field.onChange([...current, bottle.id]);
                            return;
                          }
                          if (!isOffered(bottle)) moveFocusOffBox(event, `${path}.unitId`);
                          field.onChange(current.filter((id) => id !== bottle.id));
                        }}
                        className="accent-accent"
                      />
                      {isMoved(bottle)
                        ? t('cocktails.movedBottle', {
                            name: bottle.name,
                            category: localize(bottle.category),
                          })
                        : bottle.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          }}
        />
      )}
    </li>
  );
}
