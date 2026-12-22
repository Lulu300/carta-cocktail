import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import i18n from '../../../i18n';
import { useStockWording } from './useStockWording';

describe('useStockWording', () => {
  it.each([
    ['en', 'No alert for this category.'],
    ['fr', 'Aucune alerte pour cette catégorie.'],
  ])('says in %s that a desired stock of 0 never alerts', async (language, hint) => {
    await i18n.changeLanguage(language);
    const { result } = renderHook(() => useStockWording());

    expect(result.current.thresholdHint(0, 30)).toBe(hint);
  });
});
