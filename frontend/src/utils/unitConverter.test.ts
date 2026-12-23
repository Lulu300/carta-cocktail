import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Unit } from '../types';
import { buildUnit } from '../test/factories';
import {
  isConvertible,
  toMilliliters,
  fromMilliliters,
  convertUnit,
  roundQuantity,
  formatQuantity,
  getAllConversions,
  formatUnitQuantity,
} from './unitConverter';

const mlUnit = buildUnit({
  id: 1,
  name: 'Millilitre',
  abbreviation: 'ml',
  conversionFactorToMl: 1,
});
const clUnit = buildUnit({
  id: 2,
  name: 'Centilitre',
  abbreviation: 'cl',
  conversionFactorToMl: 10,
});
const ozUnit = buildUnit({
  id: 3,
  name: 'Ounce',
  abbreviation: 'oz',
  conversionFactorToMl: 29.5735,
});
const pieceUnit = buildUnit({
  id: 4,
  name: 'Piece',
  abbreviation: 'pce',
  conversionFactorToMl: null,
});
const dashUnit = buildUnit({
  id: 5,
  name: 'Dash',
  abbreviation: 'dash',
  conversionFactorToMl: 0.6,
});
const cupUnit = buildUnit({
  id: 6,
  name: 'Tasse',
  nameTranslations: { fr: 'Tasse', en: 'Cup' },
  abbreviation: 'tasse',
  conversionFactorToMl: 250,
  menuDisplay: 'NAME',
});

describe('isConvertible', () => {
  it('should return true for unit with conversionFactorToMl', () => {
    expect(isConvertible(clUnit)).toBe(true);
  });

  it('should return false for unit with null conversionFactorToMl', () => {
    expect(isConvertible(pieceUnit)).toBe(false);
  });

  it('cannot convert a unit with a zero factor', () => {
    expect(isConvertible(buildUnit({ conversionFactorToMl: 0 }))).toBe(false);
  });

  it('should return false for undefined unit', () => {
    expect(isConvertible(undefined)).toBe(false);
  });
});

// The warning is the behavior under test: spying keeps it out of the test output
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('toMilliliters', () => {
  it('should convert cl to ml', () => {
    expect(toMilliliters(5, clUnit)).toBe(50);
  });

  it('should convert oz to ml', () => {
    expect(toMilliliters(1, ozUnit)).toBeCloseTo(29.5735);
  });

  it('should return quantity for non-convertible unit', () => {
    expect(toMilliliters(3, pieceUnit)).toBe(3);
    expect(console.warn).toHaveBeenCalledWith('Unit pce is not convertible');
  });
});

describe('fromMilliliters', () => {
  it('should convert ml to cl', () => {
    expect(fromMilliliters(50, clUnit)).toBe(5);
  });

  it('should convert ml to oz', () => {
    expect(fromMilliliters(29.5735, ozUnit)).toBeCloseTo(1);
  });

  it('should return ml value for non-convertible unit', () => {
    expect(fromMilliliters(100, pieceUnit)).toBe(100);
    expect(console.warn).toHaveBeenCalledWith('Unit pce is not convertible');
  });
});

describe('convertUnit', () => {
  it('should convert cl to oz', () => {
    const result = convertUnit(5, clUnit, ozUnit);
    // 5cl = 50ml, 50/29.5735 ≈ 1.69
    expect(result).toBeCloseTo(1.6907, 3);
  });

  it('should convert oz to cl', () => {
    const result = convertUnit(1, ozUnit, clUnit);
    // 1oz = 29.5735ml, 29.5735/10 = 2.95735
    expect(result).toBeCloseTo(2.95735);
  });
});

describe('roundQuantity', () => {
  it('keeps ml whole when it is whole, else 1 decimal', () => {
    expect(roundQuantity(50, mlUnit)).toBe(50);
    expect(roundQuantity(50.54, mlUnit)).toBe(50.5);
  });

  it('rounds units under 1 ml to 1 decimal', () => {
    expect(roundQuantity(3.46, dashUnit)).toBe(3.5);
  });

  it('rounds larger units to 2 decimals', () => {
    expect(roundQuantity(10 / 3, clUnit)).toBe(3.33);
    expect(roundQuantity(50 / 29.5735, ozUnit)).toBe(1.69);
    expect(roundQuantity(5, clUnit)).toBe(5);
  });

  it('keeps doses smaller than the usual rounding step', () => {
    expect(roundQuantity(0.0024, cupUnit)).toBe(0.0024);
    expect(roundQuantity(0.004, cupUnit)).toBe(0.004);
    expect(roundQuantity(0.03, mlUnit)).toBe(0.03);
  });
});

// E-88: cups lose most of their precision just above 0.01 with two decimals
describe('roundQuantity on small converted doses', () => {
  const DASH_DOSES = [4, 5, 6, 7];

  it.each([
    ['en', ['0.0096', '0.012', '0.014', '0.017']],
    ['fr', ['0,0096', '0,012', '0,014', '0,017']],
  ])('keeps dashes converted to cups apart and close in %s', (language, texts) => {
    const doses = DASH_DOSES.map((dashes) => {
      const exact = convertUnit(dashes, dashUnit, cupUnit);
      return { exact, shown: roundQuantity(exact, cupUnit) };
    });
    const shown = doses.map((dose) => dose.shown);

    expect(shown.map((value) => formatQuantity(value, language))).toEqual(texts);
    doses.forEach((dose, index) => {
      expect(Math.abs(dose.shown / dose.exact - 1)).toBeLessThan(0.05);
      expect(dose.shown).toBeGreaterThan(shown[index - 1] ?? 0);
    });
  });

  // 0.0192 and 0.0216 cup: the two precisions on each side of 0.02
  it.each([
    [8, '0.019', '0,019'],
    [9, '0.02', '0,02'],
  ])('writes %s dashes converted to cups with the precision of its range', (dashes, en, fr) => {
    const shown = roundQuantity(convertUnit(dashes, dashUnit, cupUnit), cupUnit);

    expect(formatQuantity(shown, 'en')).toBe(en);
    expect(formatQuantity(shown, 'fr')).toBe(fr);
  });

  it.each([
    [0.00999, '0.00999', '0,00999'],
    [0.01, '0.01', '0,01'],
    [0.0104, '0.01', '0,01'],
    [0.0196, '0.02', '0,02'],
    [0.01999, '0.02', '0,02'],
    [0.02, '0.02', '0,02'],
    [0.0204, '0.02', '0,02'],
  ])('rounds %s on each side of the thresholds', (value, en, fr) => {
    const shown = roundQuantity(value, cupUnit);

    expect(formatQuantity(shown, 'en')).toBe(en);
    expect(formatQuantity(shown, 'fr')).toBe(fr);
  });

  // Witnesses: what guests already read for everyday doses
  it.each([
    [1, clUnit, mlUnit, '10', '10'],
    [15, mlUnit, clUnit, '1.5', '1,5'],
    [1, mlUnit, clUnit, '0.1', '0,1'],
    [1, mlUnit, ozUnit, '0.03', '0,03'],
    [1.5, clUnit, ozUnit, '0.51', '0,51'],
    [4, clUnit, ozUnit, '1.35', '1,35'],
    [1.5, clUnit, buildUnit({ abbreviation: 'cs', conversionFactorToMl: 15 }), '1', '1'],
    [2, clUnit, buildUnit({ abbreviation: 'cc', conversionFactorToMl: 5 }), '4', '4'],
    [10, dashUnit, cupUnit, '0.02', '0,02'],
    [1, clUnit, cupUnit, '0.04', '0,04'],
  ])('keeps the usual display of everyday conversion #%#', (quantity, from, to, en, fr) => {
    const shown = roundQuantity(convertUnit(quantity, from, to), to);

    expect(formatQuantity(shown, 'en')).toBe(en);
    expect(formatQuantity(shown, 'fr')).toBe(fr);
  });

  it('never turns a positive dose into zero', () => {
    for (const unit of [mlUnit, clUnit, ozUnit, cupUnit]) {
      for (const value of [Number.MIN_VALUE, 1e-9, 0.00999, 0.01, 0.0199, 0.02, 0.0999, 0.1]) {
        expect(roundQuantity(value, unit)).toBeGreaterThan(0);
      }
    }
  });
});

describe('formatQuantity', () => {
  it('uses the decimal separator of the language', () => {
    expect(formatQuantity(3.33, 'en')).toBe('3.33');
    expect(formatQuantity(3.33, 'fr')).toBe('3,33');
  });

  it('writes whole numbers without decimals', () => {
    expect(formatQuantity(5, 'fr')).toBe('5');
  });

  it('separates thousands as the language does', () => {
    expect(formatQuantity(1500, 'en')).toBe('1,500');
  });

  it('keeps significant digits for tiny original quantities too', () => {
    expect(formatQuantity(0.000024, 'fr')).toBe('0,000024');
    expect(formatQuantity(Number.MIN_VALUE, 'en')).toBe('5E-324');
    expect(formatQuantity(0, 'en')).toBe('0');
  });
});

describe('getAllConversions', () => {
  it('should return empty array for non-convertible unit', () => {
    expect(getAllConversions(1, pieceUnit, [mlUnit, clUnit])).toEqual([]);
  });

  it('should return conversions for all other convertible units', () => {
    const result = getAllConversions(5, clUnit, [mlUnit, clUnit, ozUnit, pieceUnit]);
    // Should include ml and oz, but not cl (same) and not pce (non-convertible)
    expect(result).toHaveLength(2);
    expect(result.find((r) => r.unit.id === mlUnit.id)?.quantity).toBe(50);
    expect(result.find((r) => r.unit.id === ozUnit.id)?.quantity).toBe(50 / 29.5735);
  });

  it('keeps full precision until display and omits unrepresentable conversions', () => {
    expect(getAllConversions(1, dashUnit, [cupUnit])).toEqual([
      { unit: cupUnit, quantity: 0.6 / 250 },
    ]);
    expect(getAllConversions(Number.MIN_VALUE, mlUnit, [cupUnit])).toEqual([]);
    expect(getAllConversions(Number.MAX_VALUE, clUnit, [mlUnit])).toEqual([]);
  });

  it('still writes common fractions of a cup with a glyph', () => {
    expect(formatUnitQuantity(convertUnit(125, mlUnit, cupUnit), cupUnit, 'fr')).toBe('½ tasse');
    expect(formatUnitQuantity(convertUnit(62.5, mlUnit, cupUnit), cupUnit, 'en')).toBe('¼ cup');
  });

  it('should not include the source unit', () => {
    const result = getAllConversions(5, clUnit, [mlUnit, clUnit]);
    expect(result.every((r) => r.unit.id !== clUnit.id)).toBe(true);
  });
});

// E-69 (U35): what a guest reads next to an ingredient
describe('formatUnitQuantity', () => {
  const leaf = buildUnit({
    name: 'Feuille',
    nameTranslations: { fr: 'Feuille', en: 'Leaf' },
    pluralName: 'Feuilles',
    pluralNameTranslations: { fr: 'Feuilles', en: 'Leaves' },
    abbreviation: 'feuille',
    conversionFactorToMl: null,
    menuDisplay: 'NAME',
  });
  const tablespoon = buildUnit({
    name: 'Cuillère à soupe',
    abbreviation: 'cs',
    abbreviationTranslations: { en: 'tbsp' },
    conversionFactorToMl: 15,
    menuDisplay: 'ABBREVIATION',
  });
  const piece = buildUnit({
    name: 'Pièce',
    abbreviation: 'pce',
    conversionFactorToMl: null,
    menuDisplay: 'NONE',
  });

  it.each([
    [8, 'fr', '8 feuilles'],
    [8, 'en', '8 leaves'],
    [1, 'en', '1 leaf'],
    [0.5, 'en', '½ leaf'],
    [1.5, 'fr', '1½ feuille'],
    [1.5, 'en', '1½ leaves'],
    [2.2, 'fr', '2,2 feuilles'],
    [8, 'fr-FR', '8 feuilles'],
  ])('should write %s of a unit shown by its name in %s as "%s"', (quantity, language, text) => {
    expect(formatUnitQuantity(quantity, leaf, language)).toBe(text);
  });

  it('should write a unit shown by its abbreviation with the abbreviation of the language', () => {
    expect(formatUnitQuantity(1.5, tablespoon, 'en')).toBe('1.5 tbsp');
    expect(formatUnitQuantity(1.5, tablespoon, 'fr')).toBe('1,5 cs');
  });

  it('should write the quantity alone for a unit that counts the ingredient itself', () => {
    expect(formatUnitQuantity(0.5, piece, 'fr')).toBe('½');
    expect(formatUnitQuantity(0.25, piece, 'fr')).toBe('¼');
    expect(formatUnitQuantity(0.33, piece, 'fr')).toBe('⅓');
    expect(formatUnitQuantity(2.75, piece, 'en')).toBe('2¾');
    expect(formatUnitQuantity(6, piece, 'en')).toBe('6');
  });

  it('should use the stored plural only in the language of the stored name', () => {
    const zest = buildUnit({
      name: 'Zeste',
      nameTranslations: { fr: 'Zeste', en: 'Zest' },
      pluralName: 'Zestes',
      abbreviation: 'zeste',
      abbreviationTranslations: { en: 'zest' },
      conversionFactorToMl: null,
      menuDisplay: 'NAME',
    });

    expect(formatUnitQuantity(2, zest, 'fr')).toBe('2 zestes');
    expect(formatUnitQuantity(1, zest, 'en')).toBe('1 zest');
    // No English plural: the abbreviation, not a French plural or a wrong singular
    expect(formatUnitQuantity(2, zest, 'en')).toBe('2 zest');
  });

  it('should use the stored plural of a unit without translations', () => {
    const sprig = buildUnit({
      name: 'Brin',
      pluralName: 'Brins',
      conversionFactorToMl: null,
      menuDisplay: 'NAME',
    });

    expect(formatUnitQuantity(2, sprig, 'en')).toBe('2 brins');
  });

  // A custom unit the migration did not know: "6 botte" would be a wrong singular
  it.each([
    ['fr', '6 bt'],
    ['en', '6 bt'],
  ])(
    'should write the abbreviation when the plural it needs is missing, in %s',
    (language, text) => {
      const bunch = buildUnit({
        name: 'Botte',
        abbreviation: 'bt',
        conversionFactorToMl: null,
        menuDisplay: 'NAME',
      });

      expect(formatUnitQuantity(6, bunch, language)).toBe(text);
      expect(formatUnitQuantity(1, bunch, language)).toBe('1 botte');
    },
  );

  // An offline menu may hold a unit cached before the migration, without menuDisplay
  it('should write the abbreviation of a unit that has no menu display', () => {
    const cached = buildUnit({ name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 10 });
    delete (cached as Partial<Unit>).menuDisplay;

    expect(formatUnitQuantity(2, cached, 'fr')).toBe('2 cl');
  });
});
