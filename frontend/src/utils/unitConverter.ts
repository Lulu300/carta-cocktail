import type { Unit } from '../types';
import { getLocalizedName, translationIn } from './localization';

/**
 * Check if a unit can be converted based on its conversion factor
 */
export function isConvertible(unit: Unit | undefined): boolean {
  return (unit?.conversionFactorToMl ?? 0) > 0;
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
  const decimals = (unit.conversionFactorToMl ?? 1) <= 1 ? 1 : 2;
  // Leave doses smaller than one rounding step to the localized formatter.
  return quantity < 10 ** -decimals ? quantity : Number(quantity.toFixed(decimals));
}

/**
 * Write a quantity with the number format of the interface language ("3,33" in French)
 */
export function formatQuantity(quantity: number, language: string): string {
  // Below 0.01, count significant digits so that a dash still reads as 0.0024 cup.
  const precision: Intl.NumberFormatOptions =
    quantity > 0 && quantity < 0.01
      ? {
          maximumSignificantDigits: 3,
          // Avoid clipping the first nonzero digit of an exceptionally small custom dose.
          notation: quantity < 1e-6 ? 'scientific' : 'standard',
        }
      : { maximumFractionDigits: 3 };
  return new Intl.NumberFormat(language, precision).format(quantity);
}

// Fractions a recipe writes with a glyph: "½ citron vert" reads better than "0,5 citron vert".
const FRACTION_GLYPHS: [number, string][] = [
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
];

function commonFraction(quantity: number): [value: number, glyph: string] | undefined {
  const fraction = quantity - Math.floor(quantity);
  return FRACTION_GLYPHS.find(([value]) => Math.abs(fraction - value) < 0.01);
}

/** The exact value of a quantity read as a fraction: 1/3 for a stored 0.33, shown as "⅓". */
function exactCount(quantity: number): number {
  const fraction = commonFraction(quantity);
  return fraction ? Math.floor(quantity) + fraction[0] : quantity;
}

/** A counted quantity, with its fraction as a glyph when it is a common one: "½", "1½", "2,2". */
function formatCount(quantity: number, language: string): string {
  const whole = Math.floor(quantity);
  const glyph = commonFraction(quantity)?.[1];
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

/** The plural in the reader's language, if the unit has one. */
function pluralName(unit: Unit, language: string): string | undefined {
  const plural = translationIn(unit.pluralNameTranslations, language);
  if (plural) return plural;
  // The stored plural goes with the stored name: it is in this language when the name is
  const singular = translationIn(unit.nameTranslations, language);
  if (!singular || singular === unit.name) return unit.pluralName ?? undefined;
  return undefined;
}

/**
 * The name for this quantity, in the plural when it needs one. Undefined when it needs a
 * plural the unit does not have in this language: "6 botte" would be wrong.
 */
function unitName(unit: Unit, quantity: number, language: string): string | undefined {
  const name = isSingular(quantity, language)
    ? getLocalizedName(unit, language)
    : pluralName(unit, language);
  // Names are stored capitalized ("Feuille"), and follow a number here: "8 feuilles"
  return name && name.charAt(0).toLocaleLowerCase(language) + name.slice(1);
}

/**
 * A quantity as the public recipe writes it, after the unit's `menuDisplay`: "8 feuilles",
 * "½" alone for a unit that counts the ingredient itself ("½ citron vert"), or "2 cl". The
 * abbreviation is also what a name without the plural it needs falls back on ("6 bt"), and
 * what a unit cached before E-69 gets, without `menuDisplay` (offline menu).
 *
 * `quantity` is for one glass. A count multiplies the fraction it shows: three times "⅓" is 1,
 * even when the recipe stores 0.33.
 */
export function formatUnitQuantity(
  quantity: number,
  unit: Unit,
  language: string,
  glasses = 1,
): string {
  const count = exactCount(quantity) * glasses;
  if (unit.menuDisplay === 'NONE') return formatCount(count, language);
  const name = unit.menuDisplay === 'NAME' && unitName(unit, count, language);
  if (name) return `${formatCount(count, language)} ${name}`;
  return `${formatQuantity(quantity * glasses, language)} ${unitAbbreviation(unit, language)}`;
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
    .map((unit) => ({ unit, quantity: fromMilliliters(ml, unit) }))
    .filter(({ quantity }) => quantity > 0 && Number.isFinite(quantity));
}
