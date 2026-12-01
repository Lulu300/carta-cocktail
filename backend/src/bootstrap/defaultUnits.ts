import type { z } from 'zod';
import { PrismaClient } from '../generated/prisma/client';
import type { UnitMenuDisplay } from '../validation/units';
import { CaseInsensitiveIndex } from '../utils/uniqueness';

interface DefaultUnit {
  abbreviation: string;
  conversionFactorToMl: number | null;
  menuDisplay: z.output<typeof UnitMenuDisplay>;
  /** Singular and plural; the French ones are also the stored name and plural. */
  fr: [string, string];
  en: [string, string];
  /** English abbreviation, when it differs from `abbreviation`. */
  enAbbreviation?: string;
}

// Units every instance starts with. The admin may edit or delete them afterwards. The migration
// 20261201120000_unit_plural_menu_display gave the same plurals, English abbreviations and menu
// display to the default units of instances that already had them.
const DEFAULT_UNITS: DefaultUnit[] = [
  {
    abbreviation: 'cl',
    conversionFactorToMl: 10,
    menuDisplay: 'ABBREVIATION',
    fr: ['Centilitre', 'Centilitres'],
    en: ['Centiliter', 'Centiliters'],
  },
  {
    abbreviation: 'ml',
    conversionFactorToMl: 1,
    menuDisplay: 'ABBREVIATION',
    fr: ['Millilitre', 'Millilitres'],
    en: ['Milliliter', 'Milliliters'],
  },
  {
    abbreviation: 'oz',
    conversionFactorToMl: 29.5735,
    menuDisplay: 'ABBREVIATION',
    fr: ['Once (US)', 'Onces (US)'],
    en: ['Ounce (US)', 'Ounces (US)'],
  },
  {
    abbreviation: 'pce',
    conversionFactorToMl: null,
    menuDisplay: 'NONE',
    fr: ['Pièce', 'Pièces'],
    en: ['Piece', 'Pieces'],
    enAbbreviation: 'pc',
  },
  {
    abbreviation: 'trait',
    conversionFactorToMl: 0.6,
    menuDisplay: 'NAME',
    fr: ['Trait', 'Traits'],
    en: ['Dash', 'Dashes'],
    enAbbreviation: 'dash',
  },
  {
    abbreviation: 'cc',
    conversionFactorToMl: 5,
    menuDisplay: 'NAME',
    fr: ['Cuillère à café', 'Cuillères à café'],
    en: ['Teaspoon', 'Teaspoons'],
    enAbbreviation: 'tsp',
  },
  {
    abbreviation: 'cs',
    conversionFactorToMl: 15,
    menuDisplay: 'NAME',
    fr: ['Cuillère à soupe', 'Cuillères à soupe'],
    en: ['Tablespoon', 'Tablespoons'],
    enAbbreviation: 'tbsp',
  },
  {
    abbreviation: 'feuille',
    conversionFactorToMl: null,
    menuDisplay: 'NAME',
    fr: ['Feuille', 'Feuilles'],
    en: ['Leaf', 'Leaves'],
    enAbbreviation: 'leaf',
  },
  {
    abbreviation: 'tranche',
    conversionFactorToMl: null,
    menuDisplay: 'NAME',
    fr: ['Tranche', 'Tranches'],
    en: ['Slice', 'Slices'],
    enAbbreviation: 'slice',
  },
  {
    abbreviation: 'zeste',
    conversionFactorToMl: null,
    menuDisplay: 'NAME',
    fr: ['Zeste', 'Zestes'],
    en: ['Zest', 'Zests'],
    enAbbreviation: 'zest',
  },
  {
    abbreviation: 'g',
    conversionFactorToMl: null,
    menuDisplay: 'NAME',
    fr: ['Gramme', 'Grammes'],
    en: ['Gram', 'Grams'],
  },
  {
    abbreviation: 'goutte',
    conversionFactorToMl: null,
    menuDisplay: 'NAME',
    fr: ['Goutte', 'Gouttes'],
    en: ['Drop', 'Drops'],
    enAbbreviation: 'drop',
  },
  {
    abbreviation: 'rondelle',
    conversionFactorToMl: null,
    menuDisplay: 'NAME',
    fr: ['Rondelle', 'Rondelles'],
    en: ['Wheel', 'Wheels'],
    enAbbreviation: 'wheel',
  },
  {
    abbreviation: 'pincée',
    conversionFactorToMl: null,
    menuDisplay: 'NAME',
    fr: ['Pincée', 'Pincées'],
    en: ['Pinch', 'Pinches'],
    enAbbreviation: 'pinch',
  },
  {
    abbreviation: 'brin',
    conversionFactorToMl: null,
    menuDisplay: 'NAME',
    fr: ['Brin', 'Brins'],
    en: ['Sprig', 'Sprigs'],
    enAbbreviation: 'sprig',
  },
  {
    abbreviation: 'branche',
    conversionFactorToMl: null,
    menuDisplay: 'NAME',
    fr: ['Branche', 'Branches'],
    en: ['Branch', 'Branches'],
    enAbbreviation: 'branch',
  },
  {
    abbreviation: 'écorce',
    conversionFactorToMl: null,
    menuDisplay: 'NAME',
    fr: ['Écorce', 'Écorces'],
    en: ['Peel', 'Peels'],
    enAbbreviation: 'peel',
  },
  {
    abbreviation: 'tasse',
    conversionFactorToMl: 250,
    menuDisplay: 'NAME',
    fr: ['Tasse', 'Tasses'],
    en: ['Cup', 'Cups'],
    enAbbreviation: 'cup',
  },
];

/** The row a default unit is created with. */
function unitData(unit: DefaultUnit) {
  return {
    name: unit.fr[0],
    abbreviation: unit.abbreviation,
    conversionFactorToMl: unit.conversionFactorToMl,
    menuDisplay: unit.menuDisplay,
    nameTranslations: JSON.stringify({ fr: unit.fr[0], en: unit.en[0] }),
    pluralName: unit.fr[1],
    pluralNameTranslations: JSON.stringify({ fr: unit.fr[1], en: unit.en[1] }),
    abbreviationTranslations: unit.enAbbreviation
      ? JSON.stringify({ en: unit.enAbbreviation })
      : null,
  };
}

/** The rows of the default units, as a new instance gets them. */
export function defaultUnitRows() {
  return DEFAULT_UNITS.map(unitData);
}

/**
 * Creates the default units that are missing, and gives their translations to those that have none.
 * A unit is looked for by its abbreviation ignoring case, like the routes check it: an admin who
 * changed `cl` into `CL` keeps `CL`, and the seed does not add a second `cl` at the next start.
 * When older data holds several units that differ only by case ('CL' and 'Cl'), none exactly,
 * the seed leaves them as they are.
 */
export async function ensureDefaultUnits(db: PrismaClient): Promise<void> {
  const units = new CaseInsensitiveIndex(await db.unit.findMany(), (unit) => unit.abbreviation);
  for (const data of defaultUnitRows()) {
    const match = units.match(data.abbreviation);
    if (match.status === 'none') {
      await db.unit.create({ data });
    } else if (match.status === 'found' && !match.row.nameTranslations) {
      await db.unit.update({
        where: { id: match.row.id },
        data: { nameTranslations: data.nameTranslations },
      });
    }
  }
}
