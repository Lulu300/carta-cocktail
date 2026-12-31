import { useId, useState, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import type { CocktailDetail, CocktailIngredient } from '../../../types';
import { stopHeldEnter } from '../../../utils/heldEnter';
import { formatUnitQuantity } from '../../../utils/unitConverter';
import Alert from '../../ui/Alert';
import Button from '../../ui/Button';
import type { CocktailFormValues } from './cocktailFormSchema';
import { unseenChanges, type RecipeConflict, type RecipeField } from './recipeConflict';

function SavedLine({ line }: { line: CocktailIngredient }) {
  const { t, i18n } = useTranslation();
  const localizedName = useLocalizedName();
  const source = line.bottle ?? line.category ?? line.ingredient;
  const preferred = line.preferredBottles.map(({ bottle }) => bottle.name).join(', ');
  return (
    <li>
      {formatUnitQuantity(line.quantity, line.unit, i18n.language)}{' '}
      {source ? localizedName(source) : t('cocktails.unknownSource')}
      {preferred && ` (${t('cocktails.conflict.preferred', { names: preferred })})`}
    </li>
  );
}

/** The value now saved, as the admin reads it. */
function SavedValue({ field, latest }: { field: RecipeField; latest: CocktailDetail }) {
  const { t } = useTranslation();
  if (field === 'isAvailable') return <p>{t(latest.isAvailable ? 'common.yes' : 'common.no')}</p>;
  if (field === 'ingredients' && latest.ingredients.length > 0)
    return (
      <ul className="list-disc pl-5">
        {latest.ingredients.map((line) => (
          <SavedLine key={line.id} line={line} />
        ))}
      </ul>
    );
  if (field === 'instructions' && latest.instructions.length > 0)
    return (
      <ol className="list-decimal pl-5">
        {latest.instructions.map((step) => (
          <li key={step.id}>{step.text}</li>
        ))}
      </ol>
    );
  const text = field === 'ingredients' || field === 'instructions' ? '' : latest[field];
  return (
    <p className="whitespace-pre-line wrap-anywhere">{text || t('cocktails.conflict.empty')}</p>
  );
}

const FIELD_LABELS: Record<RecipeField, string> = {
  name: 'cocktails.name',
  description: 'cocktails.description',
  notes: 'cocktails.notes',
  tags: 'cocktails.tags',
  isAvailable: 'cocktails.offeredToGuests',
  ingredients: 'cocktails.ingredients',
  instructions: 'cocktails.instructions',
};

type Choice = 'mine' | 'saved';

const CHOICE_LABELS: Record<Choice, string> = {
  mine: 'cocktails.conflict.mine',
  saved: 'cocktails.conflict.saved',
};

interface ChoicesProps {
  conflict: RecipeConflict;
  draft: CocktailFormValues;
  /** Goes on with the draft, and the saved value of these fields. */
  onResume: (saved: RecipeField[]) => void;
  onDiscard: () => void;
}

/** Mount it with the version as its key: a choice is only about the values it was shown with. */
function Choices({ conflict, draft, onResume, onDiscard }: ChoicesProps) {
  const { t } = useTranslation();
  const groupId = useId();
  const [choices, setChoices] = useState<Partial<Record<RecipeField, Choice>>>({});
  const differences = unseenChanges(conflict, draft);
  const disputed = differences.filter(({ isDisputed }) => isDisputed);
  const isDecided = disputed.every(({ field }) => choices[field] !== undefined);

  const section = (field: RecipeField, choice?: ReactNode) => (
    <fieldset key={field} className="min-w-0 space-y-1">
      <legend className="font-semibold">{t(FIELD_LABELS[field])}</legend>
      <div className="text-fg">
        <SavedValue field={field} latest={conflict.latest} />
      </div>
      {choice}
    </fieldset>
  );
  const radio = (field: RecipeField, value: Choice) => (
    <label className="flex min-h-11 items-center gap-2 text-fg">
      <input
        type="radio"
        name={`${groupId}-${field}`}
        checked={choices[field] === value}
        onChange={() => setChoices((previous) => ({ ...previous, [field]: value }))}
      />
      {t(CHOICE_LABELS[value])}
    </label>
  );

  return (
    <>
      <p>{t('cocktails.conflict.draftKept')}</p>
      {differences.length > disputed.length && (
        <>
          <p>{t('cocktails.conflict.savedOnly')}</p>
          {differences.map(({ field, isDisputed }) => !isDisputed && section(field))}
        </>
      )}
      {disputed.length > 0 && (
        <>
          <p>{t('cocktails.conflict.disputed')}</p>
          {disputed.map(({ field }) =>
            section(
              field,
              <div className="flex flex-wrap gap-x-4">
                {radio(field, 'mine')}
                {radio(field, 'saved')}
              </div>,
            ),
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={!isDecided}
          onKeyDown={stopHeldEnter}
          onClick={() =>
            onResume(
              differences
                .filter(({ field, isDisputed }) => !isDisputed || choices[field] === 'saved')
                .map(({ field }) => field),
            )
          }
        >
          {t('cocktails.conflict.resume')}
        </Button>
        <Button variant="secondary" size="sm" onKeyDown={stopHeldEnter} onClick={onDiscard}>
          {t('cocktails.conflict.discard')}
        </Button>
      </div>
    </>
  );
}

interface RecipeConflictAlertProps extends Omit<ChoicesProps, 'conflict'> {
  /** Undefined until the recipe that made the server refuse the save is read. */
  conflict?: RecipeConflict;
  /** The last read of the recipe failed. */
  hasReadFailed: boolean;
  onRetry: () => void;
  ref: Ref<HTMLDivElement>;
}

/**
 * Tells that the recipe changed elsewhere (task C-102), shows what is now saved, and asks what to
 * do with the draft. Nothing enters the draft, and nothing is sent, before the admin chooses.
 */
export default function RecipeConflictAlert({
  conflict,
  hasReadFailed,
  onRetry,
  ref,
  ...choices
}: RecipeConflictAlertProps) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    // Opaque and above the form: the Save button may be far from the top of the page
    <div className="sticky bottom-4 z-10 mt-6 max-h-[60vh] overflow-y-auto rounded-control bg-surface shadow-lg">
      <Alert
        ref={ref}
        tabIndex={-1}
        tone="warning"
        size="md"
        role="group"
        aria-labelledby={titleId}
      >
        <p id={titleId} role="alert" className="font-semibold">
          {t('cocktails.conflict.title')}
        </p>
        {conflict ? (
          <Choices key={conflict.latest.recipeVersion} conflict={conflict} {...choices} />
        ) : (
          <>
            <p>{t(hasReadFailed ? 'cocktails.conflict.unread' : 'cocktails.conflict.reading')}</p>
            {hasReadFailed && (
              <Button variant="secondary" size="sm" onClick={onRetry}>
                {t('common.retry')}
              </Button>
            )}
          </>
        )}
      </Alert>
    </div>
  );
}
