import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import i18n from '../../../i18n';
import { useStockWording } from './useStockWording';

describe('useStockWording', () => {
  it.each([
    ['en', 'No alert for this category.'],
    ['fr', 'Aucune alerte pour cette catégorie.'],
  ])('says in %s when an alert cannot fire', async (language, hint) => {
    await i18n.changeLanguage(language);
    const { result } = renderHook(() => useStockWording());

    expect(result.current.thresholdHint(0, 0)).toBe(hint);
    expect(result.current.thresholdHint(0, 30)).toBe(hint);
    expect(result.current.thresholdHint(0, 100)).toBe(hint);
    expect(result.current.thresholdHint(1, 0)).toBe(hint);
  });

  it.each([
    ['en', 'Alert when the stock falls below 2 bottles: 2 full bottles and a last one at 0%.'],
    [
      'fr',
      'Alerte quand le stock passe sous 2 bouteilles : 2 bouteilles pleines et une dernière à 0 %.',
    ],
  ])(
    'keeps the plural in %s for multiple full bottles at a zero threshold',
    async (language, hint) => {
      await i18n.changeLanguage(language);
      const { result } = renderHook(() => useStockWording());

      expect(result.current.thresholdHint(3, 0)).toBe(hint);
    },
  );
});
