import { ApiError } from '../../../services/api';
import { COMPOSITION_REFUSALS, type CompositionChange, type MenuDetail } from '../../../types';

function compositionChangeOf(answer: unknown): CompositionChange | undefined {
  if (typeof answer !== 'object' || answer === null || !('composition' in answer)) return undefined;
  return answer.composition as CompositionChange;
}

/**
 * Follows the version of the composition through the change the server just saved. When it saved
 * it on a version this page did not know, the menu also changed elsewhere: the page keeps its
 * outdated version, so the server refuses the next list made from what is on screen.
 */
export function followVersion(menu: MenuDetail, answer: unknown): MenuDetail {
  const change = compositionChangeOf(answer);
  return change?.previousVersion === menu.compositionVersion
    ? { ...menu, compositionVersion: change.version }
    : menu;
}

/** Whether the server refused a list because the menu changed since it was read (task C-76). */
export function isStaleComposition(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  const body = error.body as { details?: { reason?: unknown } } | undefined;
  return body?.details?.reason === COMPOSITION_REFUSALS.stale;
}
