import { describe, expect, it } from 'vitest';
import { defaultUnitRows } from './defaultUnits';

describe('defaultUnitRows', () => {
  it('includes the conversion factors, plurals, translations and display modes for a new instance', () => {
    const units = defaultUnitRows();
    expect(units).toHaveLength(18);
    expect(units.find((unit) => unit.abbreviation === 'feuille')).toMatchObject({
      menuDisplay: 'NAME',
      pluralName: 'Feuilles',
      pluralNameTranslations: JSON.stringify({ fr: 'Feuilles', en: 'Leaves' }),
      abbreviationTranslations: JSON.stringify({ en: 'leaf' }),
    });
    expect(units.find((unit) => unit.abbreviation === 'pce')).toMatchObject({
      menuDisplay: 'NONE',
    });
    expect(units.find((unit) => unit.abbreviation === 'cl')).toMatchObject({
      menuDisplay: 'ABBREVIATION',
      conversionFactorToMl: 10,
      nameTranslations: JSON.stringify({ fr: 'Centilitre', en: 'Centiliter' }),
      abbreviationTranslations: null,
    });
  });
});
