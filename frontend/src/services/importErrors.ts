import { RECIPE_REFUSALS, type MissingExportSources } from '../types';
import { ApiError } from './http';

/** A rule an input broke, from the `details` of a validation 400: `path` is `body.ingredients.1.quantity`. */
export interface ValidationIssue {
  path: string;
  code: string;
}

/**
 * A recipe line the import cannot write, from the `details` of an `importUnresolved` 400: `line`
 * is its index in the recipe (0 for the first), `kind` what is missing (`unit`, `category`,
 * `bottle`, `ingredient`), `name` the unit abbreviation or the source name of the file, null
 * for a line without unit.
 */
export interface UnresolvedReference {
  line: number;
  kind: string;
  name: string | null;
}

/**
 * A recipe line naming a row that no longer exists, from the `details` of an `unknownReference`
 * 400: `line` is its index in the request, `field` the key naming it (`unitId`, `bottleId`…).
 */
export interface UnknownReference {
  line: number;
  field: string;
  id: number;
}

/**
 * A preferred bottle outside the category of its recipe line, from the `details` of a
 * `preferredBottleCategory` 400: `line` is its index in the request, `categoryId` the line's.
 */
export interface ForeignPreference {
  line: number;
  categoryId: number;
  bottleId: number;
}

/**
 * A preferred bottle the imported file puts in another category than its line, still without an
 * explicit choice, from the `details` of an `importPreferenceConflict` 400: both indexes start at 0.
 */
export interface UnsettledPreference {
  line: number;
  preferredIndex: number;
  name: string;
}

function isLineIndex(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function isValidationIssue(value: unknown): value is ValidationIssue {
  const issue = value as Partial<ValidationIssue> | null;
  return typeof issue?.path === 'string' && typeof issue.code === 'string';
}

function isUnresolvedReference(value: unknown): value is UnresolvedReference {
  const reference = value as Partial<UnresolvedReference> | null;
  return (
    isLineIndex(reference?.line) &&
    typeof reference.kind === 'string' &&
    (typeof reference.name === 'string' || reference.name === null)
  );
}

function isUnknownReference(value: unknown): value is UnknownReference {
  const reference = value as Partial<UnknownReference> | null;
  return (
    isLineIndex(reference?.line) &&
    typeof reference.field === 'string' &&
    typeof reference.id === 'number'
  );
}

function isForeignPreference(value: unknown): value is ForeignPreference {
  const preference = value as Partial<ForeignPreference> | null;
  return (
    isLineIndex(preference?.line) &&
    typeof preference.categoryId === 'number' &&
    typeof preference.bottleId === 'number'
  );
}

function isUnsettledPreference(value: unknown): value is UnsettledPreference {
  const preference = value as Partial<UnsettledPreference> | null;
  return (
    isLineIndex(preference?.line) &&
    isLineIndex(preference.preferredIndex) &&
    typeof preference.name === 'string'
  );
}

function isMissingExportSources(value: unknown): value is MissingExportSources {
  const cocktails = (value as Partial<MissingExportSources> | null | undefined)?.cocktails;
  return (
    Array.isArray(cocktails) &&
    cocktails.length > 0 &&
    cocktails.every(
      (cocktail) =>
        typeof cocktail?.id === 'number' &&
        typeof cocktail.name === 'string' &&
        Array.isArray(cocktail.lines),
    )
  );
}

// Each 400 sends its own shape of details: the callers keep the entries of the shape they read.
function badRequestDetails(error: unknown): unknown[] {
  if (!(error instanceof ApiError) || error.status !== 400) return [];
  const details = (error.body as { details?: unknown } | undefined)?.details;
  return Array.isArray(details) ? details : [];
}

/** Whether the server refused a recipe because it changed since it was read (task C-102). */
export function isStaleRecipe(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  const body = error.body as { details?: { reason?: unknown } } | undefined;
  return body?.details?.reason === RECIPE_REFUSALS.stale;
}

/**
 * The issues of a 400 refused by the backend's validation, empty for any other error.
 * Other 400s send `details` of another shape (unresolved or unknown references, foreign
 * preferences): their entries are left out, `body` keeps them as sent.
 */
export function readValidationIssues(error: unknown): ValidationIssue[] {
  return badRequestDetails(error)
    .filter(isValidationIssue)
    .map(({ path, code }) => ({ path, code }));
}

/** The lines of an import confirmation refused with `importUnresolved`, empty for any other error. */
export function readUnresolvedReferences(error: unknown): UnresolvedReference[] {
  return badRequestDetails(error)
    .filter(isUnresolvedReference)
    .map(({ line, kind, name }) => ({ line, kind, name }));
}

/** The lines of a recipe refused with `unknownReference`, empty for any other error. */
export function readUnknownReferences(error: unknown): UnknownReference[] {
  return badRequestDetails(error)
    .filter(isUnknownReference)
    .map(({ line, field, id }) => ({ line, field, id }));
}

/** The preferences of a recipe refused with `preferredBottleCategory`, empty for any other error. */
export function readForeignPreferences(error: unknown): ForeignPreference[] {
  return badRequestDetails(error)
    .filter(isForeignPreference)
    .map(({ line, categoryId, bottleId }) => ({ line, categoryId, bottleId }));
}

/** The preferences an import refused with `importPreferenceConflict`, empty for any other error. */
export function readUnsettledPreferences(error: unknown): UnsettledPreference[] {
  return badRequestDetails(error)
    .filter(isUnsettledPreference)
    .map(({ line, preferredIndex, name }) => ({ line, preferredIndex, name }));
}

/** The recipe lines without source that block an export (409), null for any other error. */
export function readMissingExportSources(error: unknown): MissingExportSources | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const details = (error.body as { details?: unknown } | undefined)?.details;
  return isMissingExportSources(details) ? details : null;
}
