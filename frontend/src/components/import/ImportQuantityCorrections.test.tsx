import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import i18n from '../../i18n';
import ImportQuantityCorrections from './ImportQuantityCorrections';

const withUnit = { line: 1, sourceName: 'Mint', quantity: -1.5, unitAbbreviation: 'cl' };
const withoutUnit = { line: 2, sourceName: 'Sugar', quantity: -2.5, unitAbbreviation: null };

describe('ImportQuantityCorrections', () => {
  it.each([
    {
      language: 'en',
      row: 'with a unit',
      line: withUnit,
      name: 'Row 2, Mint: quantity (cl)',
      description: 'The file gives -1.5. Enter 0 or more.',
    },
    {
      language: 'en',
      row: 'without a unit',
      line: withoutUnit,
      name: 'Row 3, Sugar: quantity',
      description: 'The file gives -2.5. Enter 0 or more.',
    },
    {
      language: 'fr',
      row: 'with a unit',
      line: withUnit,
      name: 'Ligne 2, Mint : quantité (cl)',
      description: 'Le fichier indique -1,5. Saisissez 0 ou plus.',
    },
    {
      language: 'fr',
      row: 'without a unit',
      line: withoutUnit,
      name: 'Ligne 3, Sugar : quantité',
      description: 'Le fichier indique -2,5. Saisissez 0 ou plus.',
    },
  ])(
    'names and describes the field of a line $row in $language',
    async ({ language, line, name, description }) => {
      await i18n.changeLanguage(language);
      render(<ImportQuantityCorrections lines={[line]} corrections={{}} onCorrect={vi.fn()} />);

      expect(screen.getByRole('spinbutton', { name })).toHaveAccessibleDescription(description);
    },
  );
});
