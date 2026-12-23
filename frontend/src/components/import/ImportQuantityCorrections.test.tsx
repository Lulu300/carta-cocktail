import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import i18n from '../../i18n';
import ImportQuantityCorrections from './ImportQuantityCorrections';

describe('ImportQuantityCorrections', () => {
  it.each([
    {
      language: 'en',
      withUnit: 'Row 2, Mint: quantity (cl)',
      withoutUnit: 'Row 3, Sugar: quantity',
      description: 'The file gives -1.5. Enter 0 or more.',
    },
    {
      language: 'fr',
      withUnit: 'Ligne 2, Mint : quantité (cl)',
      withoutUnit: 'Ligne 3, Sugar : quantité',
      description: 'Le fichier indique -1,5. Saisissez 0 ou plus.',
    },
  ])(
    'writes the decimal quantity and labels the fields in $language',
    async ({ language, withUnit, withoutUnit, description }) => {
      await i18n.changeLanguage(language);
      render(
        <ImportQuantityCorrections
          lines={[
            { line: 1, sourceName: 'Mint', quantity: -1.5, unitAbbreviation: 'cl' },
            { line: 2, sourceName: 'Sugar', quantity: -2, unitAbbreviation: null },
          ]}
          corrections={{}}
          onCorrect={vi.fn()}
        />,
      );

      expect(screen.getByRole('spinbutton', { name: withUnit })).toHaveAccessibleDescription(
        description,
      );
      expect(screen.getByRole('spinbutton', { name: withoutUnit })).toBeInTheDocument();
    },
  );
});
