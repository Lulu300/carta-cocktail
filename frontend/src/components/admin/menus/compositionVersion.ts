import { ApiError } from '../../../services/api';
import { COMPOSITION_REFUSALS, type CompositionChange, type MenuDetail } from '../../../types';

/**
 * Follows the version of the composition through the change the server just saved. When it saved
 * it on a version this page did not know, the menu also changed elsewhere: the page keeps its
 * outdated version, so the server refuses the next list made from what is on screen.
 *
 * An answer without a version changes nothing here: the update of the other fields of a menu, or
 * a backend older than this page, while an upgrade replaces the two images one after the other.
 */
export function followVersion(menu: MenuDetail, answer: unknown): MenuDetail {
  const change = (answer as { composition?: Partial<CompositionChange> } | null | undefined)
    ?.composition;
  return change?.version !== undefined && change.previousVersion === menu.compositionVersion
    ? { ...menu, compositionVersion: change.version }
    : menu;
}

/** Whether the server refused a list because the menu changed since it was read (task C-76). */
export function isStaleComposition(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  const body = error.body as { details?: { reason?: unknown } } | undefined;
  return body?.details?.reason === COMPOSITION_REFUSALS.stale;
}

/** A 4xx saved nothing. Any other failure may hide a saved change: an answer lost on its way, a 504. */
export function isConfirmedRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.status < 500;
}
