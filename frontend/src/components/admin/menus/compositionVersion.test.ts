import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../services/api';
import { buildMenu } from '../../../test/factories';
import type { MenuDetail } from '../../../types';
import { followVersion, isConfirmedRefusal } from './compositionVersion';

describe('followVersion', () => {
  const menu = buildMenu({ compositionVersion: 'v1' });

  it('follows a change made on the version of the page, and no other', () => {
    const composition = (previousVersion: string) => ({
      composition: { previousVersion, version: 'v3' },
    });

    expect(followVersion(menu, composition('v1')).compositionVersion).toBe('v3');
    expect(followVersion(menu, composition('v2'))).toBe(menu);
  });

  it('keeps the menu when a backend older than the page answers no version', () => {
    const older: Partial<MenuDetail> = { ...menu };
    delete older.compositionVersion;
    const olderMenu = older as MenuDetail;

    for (const answer of [undefined, null, {}, { message: 'OK' }, { composition: undefined }]) {
      expect(followVersion(menu, answer)).toBe(menu);
      expect(followVersion(olderMenu, answer)).toBe(olderMenu);
    }
  });
});

it('only takes a 4xx for a change that was not saved', () => {
  expect([400, 409, 429].map((status) => isConfirmedRefusal(new ApiError(status, '')))).toEqual([
    true,
    true,
    true,
  ]);
  expect(isConfirmedRefusal(new ApiError(504, ''))).toBe(false);
  expect(isConfirmedRefusal(new TypeError('Failed to fetch'))).toBe(false);
});
