import { describe, it, expect } from 'vitest';
import type { TFunction } from 'i18next';
import { ApiError } from '../services/api';
import i18n from '../i18n';
import {
  describeCancelledDeletion,
  describeMutationError,
  listNames,
  menuLabel,
  readDeletionImpact,
} from './deletionImpact';

const t: TFunction = i18n.t.bind(i18n);

function conflict(details: unknown) {
  return new ApiError(409, 'This category still has bottles', {
    error: 'This category still has bottles',
    details,
  });
}

function named(count: number, prefix: string) {
  return Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    name: `${prefix} ${index + 1}`,
    removedLines: 1,
  }));
}

describe('readDeletionImpact', () => {
  it('reads the cocktails, bottles and menus of a refused deletion', () => {
    const details = {
      cocktails: named(1, 'Mojito'),
      bottles: [{ id: 3, name: 'Havana 3' }],
      menus: [{ id: 2, name: 'Winter menu', isPublic: true }],
    };
    expect(readDeletionImpact(conflict(details))).toEqual(details);
  });

  it('ignores details without the menus, which every deletion impact lists', () => {
    expect(readDeletionImpact(conflict({ cocktails: named(1, 'Mojito'), bottles: [] }))).toBeNull();
  });

  it('ignores a 409 without impact details, such as a slug already taken', () => {
    expect(readDeletionImpact(new ApiError(409, 'Slug taken', { error: 'Slug taken' }))).toBeNull();
    expect(readDeletionImpact(conflict({ cocktails: 'oops', bottles: [], menus: [] }))).toBeNull();
  });

  it('ignores any other error', () => {
    expect(
      readDeletionImpact(
        new ApiError(400, 'Bad request', { details: { cocktails: [], bottles: [], menus: [] } }),
      ),
    ).toBeNull();
    expect(readDeletionImpact(new Error('Failed to fetch'))).toBeNull();
  });
});

describe('describeMutationError', () => {
  it('returns any other error unchanged', () => {
    const error = new Error('Failed to fetch');
    expect(describeMutationError(error, t)).toBe(error);
  });

  it('adds the cocktails and bottles that use the item to the backend message', () => {
    const error = conflict({
      cocktails: named(2, 'Mojito'),
      bottles: [{ id: 3, name: 'Havana 3' }],
      menus: [],
    });

    const described = describeMutationError(error, t) as Error;

    expect(described.message).toBe(
      'This category still has bottles. Used by these cocktails: Mojito 1, Mojito 2. Bottles in it: Havana 3.',
    );
  });

  it('ends with the hint that says what to change first', () => {
    const error = conflict({ cocktails: named(1, 'Mojito'), bottles: [], menus: [] });

    const described = describeMutationError(error, t, 'Change the unit first.') as Error;

    expect(described.message).toBe(
      'This category still has bottles. Used by these cocktails: Mojito 1. Change the unit first.',
    );
  });

  it('lists five names and counts the others', () => {
    const error = conflict({ cocktails: named(7, 'Cocktail'), bottles: [], menus: [] });

    const described = describeMutationError(error, t) as Error;

    expect(described.message).toBe(
      'This category still has bottles. Used by these cocktails: Cocktail 1, Cocktail 2, Cocktail 3, Cocktail 4, Cocktail 5 and 2 more.',
    );
  });

  it('keeps the punctuation of a backend message that already ends a sentence', () => {
    const error = new ApiError(409, 'In use!', {
      details: { cocktails: named(1, 'Mojito'), bottles: [], menus: [] },
    });

    expect((describeMutationError(error, t) as Error).message).toBe(
      'In use! Used by these cocktails: Mojito 1.',
    );
  });
});

describe('describeCancelledDeletion', () => {
  it('says nothing was deleted and keeps what uses the item', () => {
    const impact = { cocktails: named(1, 'Mojito'), bottles: [], menus: [] };

    expect(describeCancelledDeletion(t, impact)).toBe(
      'Nothing was deleted. Used by these cocktails: Mojito 1.',
    );
  });
});

describe('menuLabel and listNames', () => {
  it('marks a published menu', () => {
    expect(menuLabel(t, { id: 1, name: 'Winter menu', isPublic: true })).toBe(
      'Winter menu (published)',
    );
    expect(menuLabel(t, { id: 2, name: 'Terrace', isPublic: false })).toBe('Terrace');
  });

  it('joins the names', () => {
    expect(listNames(t, ['Winter menu', 'Terrace'])).toBe('Winter menu, Terrace');
  });
});
