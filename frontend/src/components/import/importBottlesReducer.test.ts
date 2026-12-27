import { describe, expect, it } from 'vitest';
import type { BottleImportPreviewResponse } from '../../types';
import { importBottlesReducer as reduce, type BottleImportState } from './importBottlesReducer';

const file = new File(['mock'], 'stock.csv');
const preview: BottleImportPreviewResponse = {
  payload: { version: 1, categories: [], bottles: [] },
  bottles: [],
  categories: [],
  errors: [],
  warnings: [],
};

function submission() {
  const upload = reduce({ step: 'upload' }, { type: 'select', file });
  const reading = reduce(upload, { type: 'preview' });
  const rows = reduce(reading, { type: 'previewed', preview });
  const edited = reduce(rows, {
    type: 'edit',
    resolutions: { categories: {}, bottles: { '0': { action: 'skip' } } },
  });
  const summary = reduce(edited, { type: 'next' });
  expect(reduce(summary, { type: 'back' })).toEqual(edited);
  return { edited, sending: reduce(summary, { type: 'submit' }) };
}

function cannotSubmit(state: BottleImportState) {
  for (const type of ['next', 'submit', 'back'] as const) {
    expect(reduce(state, { type })).toBe(state);
  }
}

describe('bottle import transitions', () => {
  it('ignores a second submit and late actions, then keeps the exact draft on refusal', () => {
    const { edited, sending } = submission();
    expect(sending.step).toBe('submitting');
    cannotSubmit(sending);
    const refused = reduce(sending, { type: 'refused', error: 'Invalid choice' });
    expect(reduce(refused, { type: 'submit' })).toBe(refused);
    const corrected = reduce(refused, { type: 'back' });
    expect(corrected).toEqual(edited);
    expect(reduce(corrected, { type: 'back' })).toMatchObject({ step: 'upload', file });
  });

  it('discards the old payload on uncertainty and needs both a stock read and a successful preview', () => {
    const { sending } = submission();
    const refreshing = reduce(sending, { type: 'uncertain' });
    expect(refreshing).not.toHaveProperty('draft');
    const failed = reduce(refreshing, { type: 'refreshFailed' });
    for (const state of [refreshing, failed]) {
      cannotSubmit(state);
      expect(reduce(state, { type: 'preview' })).toBe(state);
      expect(reduce(state, { type: 'previewed', preview })).toBe(state);
    }
    expect(reduce(failed, { type: 'retryRefresh' })).toEqual(refreshing);
    const checked = reduce(refreshing, { type: 'refreshed', matches: [] });
    cannotSubmit(checked);
    const reading = reduce(checked, { type: 'preview' });
    cannotSubmit(reading);
    const error = reduce(reading, { type: 'previewFailed', error: 'Bad file' });
    expect(error).toMatchObject({
      step: 'upload',
      file,
      checked: { fileName: file.name, matches: [] },
    });
    cannotSubmit(error);
    const again = reduce(error, { type: 'preview' });
    const reviewed = reduce(again, { type: 'previewed', preview });
    expect(reviewed).toEqual({
      step: 'resolve',
      draft: {
        file,
        preview,
        resolutions: { categories: {}, bottles: {} },
        checked: { fileName: file.name, matches: [] },
      },
    });
    expect(reduce(reviewed, { type: 'submit' })).toBe(reviewed);
  });

  it('keeps only the recovery context when dismissing a new summary', () => {
    const { sending, edited } = submission();
    const dismiss = { type: 'dismiss' } as const;
    expect(reduce(edited, dismiss)).toEqual({ step: 'upload' });
    const refreshing = reduce(sending, { type: 'uncertain' });
    const failed = reduce(refreshing, { type: 'refreshFailed' });
    const checked = reduce(refreshing, { type: 'refreshed', matches: [] });
    const reading = reduce(checked, { type: 'preview' });
    for (const state of [sending, refreshing, failed, checked, reading])
      expect(reduce(state, dismiss)).toBe(state);
    const rows = reduce(reading, { type: 'previewed', preview });
    const summary = reduce(rows, { type: 'next' });
    expect(reduce(summary, dismiss)).toEqual(checked);
    const upload = reduce(rows, { type: 'back' });
    expect(reduce(upload, dismiss)).toBe(upload);
    expect(reduce({ step: 'upload', file }, dismiss)).toEqual({ step: 'upload' });
  });

  it('requires a current check for each review and ignores a late result after dismissal', () => {
    const refreshing = reduce(submission().sending, { type: 'uncertain' });
    const first = reduce(refreshing, { type: 'refreshed', matches: [] });
    const rows = () => reduce(reduce(first, { type: 'preview' }), { type: 'previewed', preview });
    const start = () => reduce(rows(), { type: 'check' });
    const pending = start();
    if (pending.step !== 'checking') throw new Error('Missing check');
    cannotSubmit(pending);
    const late = { type: 'checked' as const, draft: pending.draft, matches: [] };
    const dismissed = reduce(pending, { type: 'dismiss' });
    expect(dismissed).toEqual(first);
    expect(reduce(dismissed, late)).toBe(dismissed);
    const next = start();
    expect(reduce(next, late)).toBe(next);
    const failed = reduce(pending, { type: 'checked', draft: pending.draft });
    expect(failed.step).toBe('checkFailed');
    expect(reduce(failed, { type: 'submit' })).toBe(failed);
    expect(reduce(failed, { type: 'back' })).toEqual(rows());
    const retry = reduce(failed, { type: 'check' });
    const summary = reduce(retry, late);
    expect(summary).toMatchObject({ step: 'confirm', current: [] });
    expect(reduce(summary, { type: 'back' })).toEqual(rows());
  });

  it('cannot leave success or confirm without a file', () => {
    const initial: BottleImportState = { step: 'upload' };
    expect(reduce(initial, { type: 'preview' })).toBe(initial);
    const result = { created: { bottles: 1 }, duplicatesCreated: 0, skippedNoCategory: 0 };
    const success = reduce(submission().sending, { type: 'success', result });
    expect(success).toEqual({ step: 'success', result });
    cannotSubmit(success);
  });
});
