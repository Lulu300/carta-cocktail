import type { Unit } from '../types';
import { getLocalizedName, translationIn } from './localization';

/**
 * Check if a unit can be converted based on its conversion factor
 */
export function isConvertible(unit: Unit | undefined): boolean {
  return unit?.conversionFactorToMl !== null && unit?.conversionFactorToMl !== undefined;
}

/**
 * Convert a quantity from one unit to milliliters
 */
export function toMilliliters(quantity: number, unit: Unit): number {
  if (!unit.conversionFactorToMl) {
    console.warn(`Unit ${unit.abbreviation} is not convertible`);
    return quantity;
  }
  return quantity * unit.conversionFactorToMl;
}

/**
 * Convert a quantity from milliliters to another unit
 */
export function fromMilliliters(ml: number, unit: Unit): number {
  if (!unit.conversionFactorToMl) {
    console.warn(`Unit ${unit.abbreviation} is not convertible`);
    return ml;
  }
  return ml / unit.conversionFactorToMl;
}

/**
 * Convert a quantity from one unit to another
 */
export function convertUnit(quantity: number, fromUnit: Unit, toUnit: Unit): number {
  const ml = toMilliliters(quantity, fromUnit);
  return fromMilliliters(ml, toUnit);
}

/**
 * Round a converted quantity to the precision that suits its unit
 */
export function roundQuantity(quantity: number, unit: Unit): number {
  const factor = unit.conversionFactorToMl || 1;

  // Very small units (dash, trait < 1ml) and ml: 1 decimal
  if (factor <= 1) {
    return Number(quantity.toFixed(1));
  }

  // cl, spoons, oz and larger: up to 2 decimals
  return Number(quantity.toFixed(2));
}

/**
 * Write a quantity with the number format of the interface language ("3,33" in French)
 */
export function formatQuantity(quantity: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 3 }).format(quantity);
}

// Fractions a recipe writes with a glyph: "½ citron vert" reads better than "0,5 citron vert".
const FRACTION_GLYPHS: [number, string][] = [
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
];

/** A counted quantity, with its fraction as a glyph when it is a common one: "½", "1½", "2,2". */
function formatCount(quantity: number, language: string): string {
  const whole = Math.floor(quantity);
  const glyph = FRACTION_GLYPHS.find(([value]) => Math.abs(quantity - whole - value) < 0.01)?.[1];
  if (!glyph) return formatQuantity(quantity, language);
  return whole > 0 ? formatQuantity(whole, language) + glyph : glyph;
}

/** The abbreviation in the interface language: "tbsp" for "cs" in English. */
export function unitAbbreviation(unit: Unit, language: string): string {
  return translationIn(unit.abbreviationTranslations, language) || unit.abbreviation;
}

// "½ feuille", "1 feuille", "2 feuilles": a fraction of one thing reads in the singular, in
// English too, where the plural rules would ask for "0.5 leaves".
function isSingular(quantity: number, language: string): boolean {
  return quantity <= 1 || new Intl.PluralRules(language).select(quantity) === 'one';
}

/** The plural in the reader's language, or the best name in that language. */
function pluralName(unit: Unit, language: string): string {
  const plural = translationIn(unit.pluralNameTranslations, language);
  if (plural) return plural;
  const singular = translationIn(unit.nameTranslations, language);
  // The stored plural goes with the stored name: it is in this language when the name is.
  // Otherwise, the singular of the language reads better than a plural in another one.
  if (unit.pluralName && (!singular || singular === unit.name)) return unit.pluralName;
  return singular || getLocalizedName(unit, language);
}

/** The name for this quantity, in the plural when it needs one. */
function unitName(unit: Unit, quantity: number, language: string): string {
  const name = isSingular(quantity, language)
    ? getLocalizedName(unit, language)
    : pluralName(unit, language);
  // Names are stored capitalized ("Feuille"), and follow a number here: "8 feuilles"
  return name.charAt(0).toLocaleLowerCase(language) + name.slice(1);
}

/**
 * A quantity as the public recipe writes it, after the unit's `menuDisplay`: "2 cl",
 * "8 feuilles", or "½" alone for a unit that counts the ingredient itself ("½ citron vert").
 */
export function formatUnitQuantity(quantity: number, unit: Unit, language: string): string {
  if (unit.menuDisplay === 'ABBREVIATION') {
    return `${formatQuantity(quantity, language)} ${unitAbbreviation(unit, language)}`;
  }
  const count = formatCount(quantity, language);
  return unit.menuDisplay === 'NONE' ? count : `${count} ${unitName(unit, quantity, language)}`;
}

/**
 * Get all possible unit conversions for display
 */
export function getAllConversions(
  quantity: number,
  fromUnit: Unit,
  allUnits: Unit[],
): Array<{ unit: Unit; quantity: number }> {
  if (!isConvertible(fromUnit)) {
    return [];
  }

  const ml = toMilliliters(quantity, fromUnit);

  return allUnits
    .filter((unit) => isConvertible(unit) && unit.id !== fromUnit.id)
    .map((unit) => {
      return { unit, quantity: roundQuantity(fromMilliliters(ml, unit), unit) };
    });
}
