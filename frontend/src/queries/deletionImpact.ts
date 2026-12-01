import type { TFunction } from 'i18next';
import { ApiError } from '../services/api';
import type { DeletionImpact } from '../types';

// Enough to recognise the items in a toast; a category may hold dozens of bottles.
const MAX_LISTED_NAMES = 5;

// Backend messages carry no final full stop; the sentences added after them must not run into them.
const SENTENCE_END = /[.!?…]$/;

function isNamedList(value: unknown): value is { name: string }[] {
  return Array.isArray(value) && value.every((item) => typeof item?.name === 'string');
}

/** The impact of a deletion refused because the item is in use, or null for any other error. */
export function readDeletionImpact(error: unknown): DeletionImpact | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const details = (error.body as { details?: Partial<DeletionImpact> } | undefined)?.details;
  const lists = [details?.cocktails, details?.bottles, details?.menus];
  if (!lists.every(isNamedList)) return null;
  return details as DeletionImpact;
}

/** "Mojito, Daiquiri", or the first five names and "and 2 more". */
export function listNames(t: TFunction, names: string[]): string {
  const listed = names.slice(0, MAX_LISTED_NAMES).join(', ');
  const hidden = names.length - MAX_LISTED_NAMES;
  return hidden > 0 ? `${listed} ${t('deletion.more', { count: hidden })}` : listed;
}

/** A menu a deletion changes, as the admin reads it: "Winter menu (published)". */
export function menuLabel(t: TFunction, menu: DeletionImpact['menus'][number]): string {
  return menu.isPublic ? t('deletion.publishedMenu', { name: menu.name }) : menu.name;
}

function asSentence(text: string): string {
  const trimmed = text.trim();
  return SENTENCE_END.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** One sentence per kind of user: the recipes, and the bottles of a category. */
function describeUsage(t: TFunction, { cocktails, bottles }: DeletionImpact): string[] {
  const names = (items: { name: string }[]) =>
    listNames(
      t,
      items.map((item) => item.name),
    );
  const sentences: string[] = [];
  if (cocktails.length > 0)
    sentences.push(t('deletion.usedByCocktails', { names: names(cocktails) }));
  if (bottles.length > 0) sentences.push(t('deletion.usedByBottles', { names: names(bottles) }));
  return sentences;
}

/**
 * The error to show for a failed mutation. A deletion refused because the item
 * is in use keeps the backend message and names the cocktails and bottles that
 * use it, so the admin knows what to change first. `inUseHint`, already
 * translated, tells how to do it.
 */
export function describeMutationError(error: unknown, t: TFunction, inUseHint?: string): unknown {
  const impact = readDeletionImpact(error);
  if (!impact) return error;

  const parts = [asSentence((error as Error).message), ...describeUsage(t, impact)];
  if (inUseHint) parts.push(inUseHint);
  return new Error(parts.join(' '));
}

/**
 * What a cancelled forced deletion leaves: nothing changed, and what still uses
 * the item, so the admin can change it first. Not an error.
 */
export function describeCancelledDeletion(t: TFunction, impact: DeletionImpact): string {
  return [t('deletion.cancelled'), ...describeUsage(t, impact)].join(' ');
}
