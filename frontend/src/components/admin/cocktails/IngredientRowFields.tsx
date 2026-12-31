import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type SyntheticEvent,
} from 'react';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import { useBottleDeletions } from '../../../queries/bottles';
import Button from '../../ui/Button';
import IconButton from '../../ui/IconButton';
import Input from '../../ui/Input';
import Select from '../../ui/Select';
import { SOURCE_KEYS, SOURCE_TYPES, type Bottle, type SourceType } from '../../../types';
import {
  isKeptStoredDefect,
  isSourceType,
  withoutRowPreferences,
  type CocktailFormValues,
} from './cocktailFormSchema';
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

const PREFERENCE_BOXES = 'input[type="checkbox"]';
const PREFERENCE_CONTROLS = `${PREFERENCE_BOXES}, button[value]`;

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

/** The box of a preferred bottle, or the button that removes it. Both hold its id as value. */
type PreferenceControl = HTMLInputElement | HTMLButtonElement;

/** The control of a preferred bottle that has the focus in this row, if any. */
function focusedPreference(row: HTMLElement | null): PreferenceControl | undefined {
  const active = document.activeElement;
  if (!row?.contains(active) || !active?.matches(PREFERENCE_CONTROLS)) return;
  return active as PreferenceControl;
}

/**
 * Unticking a box may remove it from the page while it shows the focus. As when a toast closes
 * (Toaster), the focus moves before that, or it would fall back to the body: to the next box,
 * else the previous one, else the unit of the line. The delete button is nearer than the unit,
 * but a second press of Space would remove the line. The same goes for the button that removes a
 * refused bottle, and for the other such buttons of the line.
 */
function moveFocusOff(
  { currentTarget: control, nativeEvent }: SyntheticEvent<PreferenceControl>,
  unitName: string,
) {
  // focus() may scroll the page, which a click or a tap must not do. A box reached with Tab still
  // matches :focus-visible when it is clicked, but the click then has a positive count (`detail`).
  // No count, or zero, does not prove that the keyboard was used: :focus-visible alone decides.
  const hasClickCount = nativeEvent instanceof UIEvent && nativeEvent.detail > 0;
  if (hasClickCount || !control.matches(':focus-visible')) return;
  focusNeighbour(control, unitName);
}

function focusNeighbour(
  control: PreferenceControl,
  unitName: string,
  excluded?: ReadonlySet<number>,
  // Given for a control that already left the page
  row: HTMLElement | null = control.closest('li'),
) {
  // Two confirmations can precede the same render. Skip neighbours about to disappear too.
  const inputs = row?.querySelectorAll<HTMLInputElement>(PREFERENCE_BOXES) ?? [];
  const boxes = [...inputs].filter(
    (input) => input === control || !excluded?.has(Number(input.value)),
  );
  // The removal buttons come after every box: the last box is the one before them.
  const index = control instanceof HTMLInputElement ? boxes.indexOf(control) : boxes.length;
  // Not setFocus of React Hook Form: it waits for a timeout, once the box is gone.
  const unit = row?.querySelector<HTMLElement>(`[name="${unitName}"]`);
  (boxes[index + 1] ?? boxes[index - 1] ?? unit)?.focus();
}

/**
 * Enter removes a refused bottle as the key goes down, and the focus moves to a box or the unit.
 * Held down, the key would then submit the form from there: one gesture must not remove and save.
 * Only the repeats of that press are stopped, wherever the focus went. The next press is free.
 */
function stopHeldEnter(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.key !== 'Enter') return;
  // Held down since another control: that press was not meant for this button.
  if (event.repeat) {
    event.preventDefault();
    return;
  }
  const page = event.currentTarget.ownerDocument;
  const release = () => {
    page.removeEventListener('keydown', onKeyDown, true);
    page.removeEventListener('keyup', onKeyUp, true);
  };
  const onKeyDown = (next: globalThis.KeyboardEvent) => {
    if (next.key !== 'Enter') return;
    if (next.repeat) next.preventDefault();
    // The release went to another window: this is already a new press.
    else release();
  };
  const onKeyUp = (next: globalThis.KeyboardEvent) => {
    if (next.key === 'Enter') release();
  };
  page.addEventListener('keydown', onKeyDown, true);
  page.addEventListener('keyup', onKeyUp, true);
}

interface IngredientRowFieldsProps {
  index: number;
  lists: RecipeLists;
  /** Preferred bottles of this row the server did not find, with the last attempt that said so. */
  refused?: ReadonlyMap<number, number>;
  /** The last failed save: a bottle it did not name was refused by an earlier one. */
  attempt: number;
  onRemove: () => void;
}

/** One recipe line: its source, the bottle, category or ingredient, the quantity and the unit. */
export default function IngredientRowFields({
  index,
  lists,
  refused,
  attempt,
  onRemove,
}: IngredientRowFieldsProps) {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const errorText = useErrorText();
  const errorId = useId();
  const helpId = useId();
  const preferredHelpId = useId();
  const refusedId = useId();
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
  const element = useRef<HTMLLIElement>(null);
  useLayoutEffect(
    () =>
      deletions.subscribe((id) => {
        const active = focusedPreference(element.current);
        if (active && Number(active.value) === id)
          focusNeighbour(active, `${path}.unitId`, deletions.getSnapshot());
      }),
    [deletions, path],
  );

  // Reading the stock again swaps the box of a refused bottle for its removal button, or back.
  // React runs this cleanup before the control leaves the page, while it still has the focus.
  const lostFocus = useRef<PreferenceControl>(undefined);
  const watchFocus = useCallback(
    (control: PreferenceControl | null) => () => {
      if (control && document.activeElement === control) lostFocus.current = control;
    },
    [],
  );
  useLayoutEffect(() => {
    const lost = lostFocus.current;
    lostFocus.current = undefined;
    if (!lost || document.activeElement !== document.body) return;
    const controls = element.current?.querySelectorAll<PreferenceControl>(PREFERENCE_CONTROLS);
    const same = [...(controls ?? [])].find(({ value }) => value === lost.value);
    if (same) same.focus({ preventScroll: true });
    // Not removed by hand: the refusal itself is gone, as after a change of session.
    else if (
      lost instanceof HTMLButtonElement &&
      getValues(`${path}.preferredBottleIds`).includes(Number(lost.value))
    )
      focusNeighbour(lost, `${path}.unitId`, undefined, element.current);
  });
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

  const isCategory = sourceType === 'CATEGORY';
  const choices = excluded.size
    ? lists.bottles.filter((bottle) => !excluded.has(bottle.id))
    : lists.bottles;
  const refusedIds = row.preferredBottleIds.filter((id) => isCategory && refused?.has(id));
  const hasBox = (id: number) => categoryId != null && choices.some((bottle) => bottle.id === id);
  const refusedTextId = (id: number) => `${refusedId}-${id}`;

  /** Takes the refused bottle out of this row alone, and says what is left to prefer. */
  const withoutRefused = (id: number): number[] => {
    // A delayed event can still hold the previous row.
    const current = getValues(path);
    const updated = withoutRowPreferences(current, new Set([id]));
    // The loaded line loses it too: a defect it already had can still be saved as is.
    if (updated.storedLine !== current.storedLine)
      setValue(`${path}.storedLine`, updated.storedLine);
    return updated.preferredBottleIds;
  };

  return (
    <li ref={element} className="bg-surface-2 rounded-control p-3 space-y-2">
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

      {isCategory && categoryId != null && (
        <Controller
          control={control}
          name={`${path}.preferredBottleIds`}
          render={({ field }) => {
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
              <fieldset className="pl-2" aria-describedby={preferredHelpId}>
                <legend className="text-xs text-fg-muted">{t('cocktails.preferredBottles')}</legend>
                <p id={preferredHelpId} className="text-xs text-fg-muted mb-1">
                  {t(preferredHelpKey(categoryBottles.length, listedBottles.length - movedCount))}
                  {movedCount > 0 && ` ${t('cocktails.movedBottlesHelp')}`}
                </p>
                <div className="flex flex-wrap gap-2">
                  {listedBottles.map((bottle) => (
                    <label key={bottle.id} className="flex items-center gap-1 text-xs text-fg">
                      <input
                        ref={watchFocus}
                        type="checkbox"
                        value={bottle.id}
                        checked={field.value.includes(bottle.id)}
                        aria-describedby={
                          refusedIds.includes(bottle.id) ? refusedTextId(bottle.id) : undefined
                        }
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
                          if (!isOffered(bottle)) moveFocusOff(event, `${path}.unitId`);
                          field.onChange(
                            refused?.has(bottle.id)
                              ? withoutRefused(bottle.id)
                              : current.filter((id) => id !== bottle.id),
                          );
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
      {isCategory && (
        // On the page before its text, or screen readers may not announce it
        <div role="status" className="space-y-1 pl-2 empty:sr-only">
          {refusedIds.map((id) => (
            <div key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {/* A new element for each refusal, so that the same words are announced again */}
              <p key={refused?.get(id)} id={refusedTextId(id)} className="text-xs text-danger">
                {t(
                  refused?.get(id) === attempt
                    ? 'cocktails.preferenceNotFound'
                    : 'cocktails.preferenceNotFoundEarlier',
                  { id },
                )}
              </p>
              {!hasBox(id) && (
                <Button
                  ref={watchFocus}
                  value={id}
                  variant="secondary"
                  size="sm"
                  // Tab scrolls the button into view, not its 4 px outline
                  className="scroll-my-[5px]"
                  aria-describedby={refusedTextId(id)}
                  onKeyDown={stopHeldEnter}
                  onClick={(event) => {
                    moveFocusOff(event, `${path}.unitId`);
                    setValue(`${path}.preferredBottleIds`, withoutRefused(id), dirty);
                  }}
                >
                  {t('cocktails.removePreference')}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </li>
  );
}
