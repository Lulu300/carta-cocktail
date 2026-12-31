import type {
  EntityResolutionAction,
  ImportEntityResolution,
  ImportMatchStatus,
} from '../../types';
import { caseInsensitiveKey } from '../../utils/invisibleCharacters';
import {
  existingRowFor,
  isConflictingPreference,
  isPendingReuse,
  isResolutionComplete,
  resolutionKey,
  type ExistingRows,
  type ImportEntityType,
} from './importResolutions';
import type { MatchTone } from './MatchStatus';
import type { ExistingOption } from './useImportReferenceLists';

export type ResolutionChoice = EntityResolutionAction['action'];

/** What a row offers and shows as selected for a referenced entity. */
export interface EntitySelection {
  /** Undefined when the admin must pick an action, including after a lost reuse. */
  choice: ResolutionChoice | undefined;
  options: ExistingOption[];
  /** The entity "use existing" starts from; undefined when the admin must pick one. */
  suggestedId: number | undefined;
  /** Empty until the admin picks one of several matches. */
  selectedId: number | '';
}

export interface MatchPresentation {
  tone: MatchTone;
  labelKey: string;
}

const DEFAULT_PRESENTATIONS: Record<ImportMatchStatus, MatchPresentation> = {
  matched: { tone: 'success', labelKey: 'cocktails.importWizard.matched' },
  missing: { tone: 'warning', labelKey: 'cocktails.importWizard.missing' },
  ambiguous: { tone: 'danger', labelKey: 'importMatches.ambiguous' },
};

const SETTLED_PRESENTATION: MatchPresentation = {
  tone: 'info',
  labelKey: 'cocktails.importWizard.bottleChosen',
};

const CHOICE_REQUIRED_PRESENTATION: MatchPresentation = {
  tone: 'danger',
  labelKey: 'cocktails.importWizard.chooseBottle',
};

function manualBottlePick(type: ImportEntityType, resolution: EntityResolutionAction | undefined) {
  return type === 'bottles' && resolution?.explicit && resolution.action === 'use_existing'
    ? resolution
    : undefined;
}

/** A proposal that replaced the match shown in the summary (`recipeBottleChoices`). The admin's
 * own click on "use existing" is explicit, even while no bottle is picked. */
function isUnconfirmedProposal(
  type: ImportEntityType,
  resolution: EntityResolutionAction | undefined,
): boolean {
  return (
    type === 'bottles' &&
    resolution?.action === 'use_existing' &&
    resolution.existingId === undefined &&
    !resolution.explicit
  );
}

function isDefaultResolution(
  { status, existingMatch }: Pick<ImportEntityResolution, 'status' | 'existingMatch'>,
  resolution: EntityResolutionAction | undefined,
): boolean {
  if (!resolution) return false;
  if (status === 'missing') return resolution.action === 'create';
  if (status === 'matched') {
    return (
      resolution.action === 'use_existing' &&
      existingMatch !== null &&
      resolution.existingId === existingMatch.id
    );
  }
  return false;
}

/**
 * Shared tone and label key for `MatchDot` and `MatchBadge` in `ImportEntityRow`.
 * Keeps `entity.status` intact for C-71 and C-86 rules while reflecting whether the admin's
 * choice is complete, still required, or differs from the preview's default.
 */
export function matchStatusPresentation(
  entity: Pick<ImportEntityResolution, 'status' | 'existingMatch'>,
  type: ImportEntityType,
  resolution: EntityResolutionAction | undefined,
  existingRows: ExistingRows,
): MatchPresentation {
  if (isDefaultResolution(entity, resolution)) return DEFAULT_PRESENTATIONS[entity.status];
  if (isResolutionComplete(type, resolution, existingRows)) return SETTLED_PRESENTATION;
  if (type === 'bottles') return CHOICE_REQUIRED_PRESENTATION;
  if (entity.status === 'ambiguous') return DEFAULT_PRESENTATIONS.ambiguous;
  return resolution?.action === 'create'
    ? DEFAULT_PRESENTATIONS.missing
    : CHOICE_REQUIRED_PRESENTATION;
}

/**
 * A bottle only maps to a bottle of the same category: the destination the admin gave the
 * category, else the category of the file, compared like the backend compares category names
 * (`caseInsensitiveKey`).
 */
function optionsInCategory(
  { ref, targetCategoryId }: ImportEntityResolution,
  type: ImportEntityType,
  options: ExistingOption[],
): ExistingOption[] {
  if (targetCategoryId !== undefined)
    return options.filter((option) => option.categoryId === targetCategoryId);
  if (type !== 'bottles' || !ref.categoryName) return options;
  const categoryKey = caseInsensitiveKey(ref.categoryName);
  return options.filter(
    ({ category }) =>
      category?.name !== undefined && caseInsensitiveKey(category.name) === categoryKey,
  );
}

/** The entities the admin can pick. The backend's matches stay listed while the lists load. */
function pickableOptions(
  entity: ImportEntityResolution,
  type: ImportEntityType,
  options: ExistingOption[],
  stockOnly: boolean,
  substitute?: ExistingOption,
): ExistingOption[] {
  const sameCategory = optionsInCategory(entity, type, options);
  if (stockOnly) return sameCategory;
  // A preview or a remembered substitute can still describe the file's category
  // after the admin has picked a different destination.
  const matches = optionsInCategory(
    entity,
    type,
    entity.existingMatch ? [entity.existingMatch] : (entity.ambiguousMatches ?? []),
  );
  const unlisted = matches.filter(
    (match) => !sameCategory.some((option) => option.id === match.id),
  );
  if (type !== 'bottles' || isConflictingPreference(entity.ref))
    return [...unlisted, ...sameCategory];
  // A candidate in this preview may have moved or been renamed since the old GET.
  // An earlier substitute is only a fallback for this occurrence, never for another.
  const offered = [
    ...unlisted,
    ...sameCategory.map((row) => matches.find((match) => match.id === row.id) ?? row),
  ];
  if (substitute && !offered.some((row) => row.id === substitute.id))
    offered.push(...optionsInCategory(entity, type, [substitute]));
  return offered;
}

/** Of several matches, or several substitutes for a missing bottle, none is picked for the admin. */
function suggestedOption(
  { status, existingMatch }: ImportEntityResolution,
  type: ImportEntityType,
  options: ExistingOption[],
): number | undefined {
  if (status === 'ambiguous') return undefined;
  if (type === 'bottles' && existingMatch)
    return options.find((row) => row.id === existingMatch.id)?.id;
  if (type === 'bottles' && status !== 'matched' && options.length !== 1) return undefined;
  return existingMatch?.id ?? options[0]?.id;
}

/** What a row shows as chosen before the admin acts: nothing for a conflict, only theirs to settle. */
function defaultChoice({ ref, status }: ImportEntityResolution): ResolutionChoice | undefined {
  if (isConflictingPreference(ref)) return undefined;
  // An ambiguous entity has no resolution until the admin picks one of its matches
  return status === 'missing' ? 'create' : 'use_existing';
}

// A click must not change which ambiguous candidates are available. Conflicting
// preferences keep their own rules, as do the other kinds of entity.
function stockReplacesMatches(
  entity: ImportEntityResolution,
  type: ImportEntityType,
  manual: boolean,
) {
  return (
    type === 'bottles' &&
    !isConflictingPreference(entity.ref) &&
    (entity.status === 'ambiguous' || manual)
  );
}

export function entitySelection(
  entity: ImportEntityResolution,
  type: ImportEntityType,
  existingOptions: ExistingOption[],
  resolution: EntityResolutionAction | undefined,
  hasReadStockSincePreview = false,
  substitute?: ExistingOption,
): EntitySelection {
  const manual = manualBottlePick(type, resolution);
  const stockOnly = hasReadStockSincePreview && stockReplacesMatches(entity, type, Boolean(manual));
  const options = pickableOptions(entity, type, existingOptions, stockOnly, substitute);
  const suggestedId =
    stockOnly && manual ? manual.existingId : suggestedOption(entity, type, options);
  if (isPendingReuse(resolution) || isUnconfirmedProposal(type, resolution))
    return { choice: undefined, options, suggestedId, selectedId: '' };
  // A native select falls back to its first option when its value is absent.
  // A manual bottle choice must stay blank until the chosen id is listed.
  if (manual && !options.some(({ id }) => id === manual.existingId))
    return { choice: manual.action, options, suggestedId: undefined, selectedId: '' };
  return {
    choice: resolution?.action ?? defaultChoice(entity),
    options,
    suggestedId,
    selectedId: resolution?.existingId ?? suggestedId ?? '',
  };
}

/** A stock unit that converts otherwise than the file. Null is a unit without conversion. */
export interface ConversionGap {
  unit: string;
  inFile: number | null;
  inStock: number | null;
}

/**
 * The gap between the file and the stock unit the import would use now, picked or met by the name
 * typed for a new one. Only for spellings of the file merged into one unit: the preview says it for
 * its own match (`stockConversion`), this follows the choice of the admin.
 */
export function mergedConversionGap(
  { ref }: ImportEntityResolution,
  type: ImportEntityType,
  resolution: EntityResolutionAction | undefined,
  { options, selectedId }: EntitySelection,
  existingRows: ExistingRows,
): ConversionGap | undefined {
  if (type !== 'units' || !ref.merged) return undefined;
  let unit: Pick<ExistingOption, 'name' | 'abbreviation' | 'conversionFactorToMl'> | undefined;
  if (resolution?.action === 'create') {
    const match = existingRowFor('units', resolution.data ?? ref, existingRows);
    if (match.status === 'found') unit = match.row;
  } else {
    unit = options.find((option) => option.id === selectedId);
  }
  if (!unit) return undefined;
  const inFile = ref.conversionFactorToMl ?? null;
  const inStock = unit.conversionFactorToMl ?? null;
  return inFile === inStock ? undefined : { unit: unit.abbreviation ?? unit.name, inFile, inStock };
}

/** True when a row of the list shows a conversion gap, which may be folded or out of view. */
export function hasMergedConversionGap(
  units: ImportEntityResolution[],
  resolutions: Record<string, EntityResolutionAction>,
  existingRows: ExistingRows,
): boolean {
  return units.some((entity) => {
    const resolution = resolutions[resolutionKey('units', entity.ref)];
    const selection = entitySelection(entity, 'units', existingRows.units, resolution);
    return mergedConversionGap(entity, 'units', resolution, selection, existingRows) !== undefined;
  });
}
