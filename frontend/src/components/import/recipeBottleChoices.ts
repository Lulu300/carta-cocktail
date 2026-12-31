import type { EntityResolutionAction, ImportPreviewResponse } from '../../types';
import { caseInsensitiveKey } from '../../utils/invisibleCharacters';
import { entitySelection } from './entitySelection';
import {
  buildAutoResolutions,
  existingRowFor,
  isConflictingPreference,
  type ImportResolutions,
} from './importResolutions';
import type { ImportReferenceLists } from './useImportReferenceLists';

type BottleMatch = ImportPreviewResponse['bottles'][number];

/** Match against the destination selected for a category, including a creation
 * whose edited name resolves to an existing category. Keep file keys unchanged. */
export function bottleDestinations(
  preview: ImportPreviewResponse,
  resolutions: ImportResolutions,
  lists: ImportReferenceLists,
) {
  const targets = new Map<string, number | string>();
  for (const { ref } of preview.categories) {
    const key = ref.name.toLowerCase();
    const choice = resolutions.categories[key];
    if (choice?.existingId) targets.set(key, choice.existingId);
    if (choice?.action === 'create' && choice.data) {
      const existing = existingRowFor('categories', choice.data, lists);
      targets.set(
        key,
        existing.status === 'found'
          ? existing.row.id
          : caseInsensitiveKey(choice.data.name?.trim() || ref.name),
      );
    }
  }
  return targets;
}

function invalidatedChoice(
  entry: BottleMatch,
  manual: EntityResolutionAction,
  options: BottleMatch[],
  lists: ImportReferenceLists,
): EntityResolutionAction | undefined {
  // An incomplete action blocks automatic resolution, even if the source returns.
  if (
    manual.action === 'reuse_created' &&
    manual.createdKey &&
    !options.some((other) => other.ref.key === manual.createdKey)
  )
    return { action: 'reuse_created', explicit: true };
  if (manual.existingId === undefined) return;
  // A later preview can supply a candidate missing from an older GET, but it
  // says nothing about a substitute picked from stock alone. Check the same
  // options as the row and summary, including this occurrence's fallback.
  if (lists.bottleRead === 'none' && !isConflictingPreference(entry.ref)) return;
  if (
    entitySelection(
      entry,
      'bottles',
      lists.bottles,
      manual,
      lists.bottleRead === 'sincePreview',
      lists.substitutes?.get(entry.ref.key),
    ).selectedId === ''
  )
    return { action: 'use_existing', explicit: true };
}

/** Occurrences whose automatic match gave way to another bottle or to a creation.
 * A match that became ambiguous has no proposal left and is already incomplete. */
export function replacedMatches(
  before: ImportResolutions['bottles'],
  after: ImportResolutions['bottles'],
): string[] {
  return Object.keys(before).filter((key) => {
    const shown = before[key];
    const proposal = after[key];
    if (shown?.action !== 'use_existing' || shown.explicit) return false;
    if (!proposal || proposal.explicit) return false;
    return proposal.action === 'create' || proposal.existingId !== shown.existingId;
  });
}

/** Derive both the displayed matches and the payload from the same category choices.
 * The server independently checks them in its transaction. */
export function recipeBottleChoices(
  preview: ImportPreviewResponse,
  resolutions: ImportResolutions,
  lists: ImportReferenceLists,
  requiredChoices: ReadonlySet<string> = new Set(),
) {
  const targets = bottleDestinations(preview, resolutions, lists);
  const destination = ({ ref }: BottleMatch) => targets.get(ref.categoryName.toLowerCase());
  // A conflicting preference still names a bottle of the category the file gives it
  const statedDestination = ({ ref }: BottleMatch) =>
    targets.get((ref.conflictingCategoryName ?? ref.categoryName).toLowerCase());
  const sameName = (a: string, b: string) => caseInsensitiveKey(a) === caseInsensitiveKey(b);
  const bottles = preview.bottles.map(
    (entry): BottleMatch & { targetCategoryId?: number | null } => {
      const { ref } = entry;
      const target = destination(entry);
      if (target === undefined) return entry;
      const original = preview.categories.find(
        ({ ref: category }) => category.name.toLowerCase() === ref.categoryName.toLowerCase(),
      );
      const unchanged =
        target === (original?.existingMatch?.id ?? caseInsensitiveKey(ref.categoryName));
      const repeated = preview.bottles.some(
        (other) =>
          other !== entry &&
          statedDestination(other) === target &&
          sameName(other.ref.name, ref.name),
      );
      if (unchanged && (!repeated || entry.status === 'ambiguous')) {
        return typeof target === 'number' ? { ...entry, targetCategoryId: target } : entry;
      }
      const targetCategoryId = typeof target === 'number' ? target : null;
      const candidates = lists.bottles.filter(
        (row) => row.categoryId === targetCategoryId && sameName(row.name, ref.name),
      );
      if (isConflictingPreference(ref) || repeated || candidates.length > 1)
        return {
          ref,
          targetCategoryId,
          existingMatch: null,
          status: 'ambiguous',
          ambiguousMatches: candidates,
        };
      return {
        ref,
        targetCategoryId,
        existingMatch: candidates[0] ?? null,
        status: candidates.length ? 'matched' : 'missing',
      };
    },
  );
  const effective = { ...preview, bottles };
  const choices = buildAutoResolutions(effective).bottles;
  const reusable: Record<string, BottleMatch['ref'][]> = {};
  const creations: BottleMatch[] = [];
  const invalidated: ImportResolutions['bottles'] = {};
  for (const entry of bottles) {
    const { ref } = entry;
    const isConflicting = isConflictingPreference(ref);
    const options = creations.filter(
      (other) =>
        !isConflicting &&
        destination(other) === destination(entry) &&
        sameName(other.ref.name, ref.name),
    );
    reusable[ref.key] = options.map((other) => ({
      ...other.ref,
      name: choices[other.ref.key]?.data?.name ?? other.ref.name,
    }));
    const manual = resolutions.bottles[ref.key];
    if (manual?.explicit) {
      const lost = invalidatedChoice(entry, manual, options, lists);
      if (lost && isConflicting) delete choices[ref.key];
      else if (lost) {
        choices[ref.key] = lost;
        invalidated[ref.key] = lost;
      } else choices[ref.key] = manual;
    } else if (requiredChoices.has(ref.key) && choices[ref.key]) {
      // Offer the proposal without selecting it. Like a lost choice, an incomplete
      // action blocks the import, but only the admin's click makes it explicit.
      choices[ref.key] = { action: 'use_existing' };
    }
    if (choices[ref.key]?.action === 'create') creations.push(entry);
  }
  return {
    preview: effective,
    resolutions: { ...resolutions, bottles: choices },
    reusable,
    invalidated: Object.keys(invalidated).length ? invalidated : undefined,
  };
}
