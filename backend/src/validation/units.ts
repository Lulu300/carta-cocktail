import { z } from 'zod';
import { CocktailRef, Id, RequiredText, StoredTranslations, Translations } from './common';

// null: the unit cannot be converted to ml (piece, leaf...)
export const ConversionFactorToMl = z.number().nonnegative().nullable();

/**
 * How the public recipe writes a quantity of the unit: its abbreviation ("2 cl"), its name with
 * the plural ("2 feuilles"), or the quantity alone ("½ citron vert"), for a unit that counts the
 * ingredient itself.
 */
export const UNIT_MENU_DISPLAYS = ['ABBREVIATION', 'NAME', 'NONE'] as const;
export const UnitMenuDisplay = z.enum(UNIT_MENU_DISPLAYS);

export const UnitCreate = z.object({
  name: RequiredText,
  abbreviation: RequiredText,
  conversionFactorToMl: ConversionFactorToMl.optional(),
  nameTranslations: Translations.optional(),
  /** Blank or null: the name serves for any quantity. */
  pluralName: z.string().trim().nullish(),
  pluralNameTranslations: Translations.optional(),
  abbreviationTranslations: Translations.optional(),
  /** Left out: ABBREVIATION for a unit converted to ml, NAME otherwise. */
  menuDisplay: UnitMenuDisplay.optional(),
});

export const UnitUpdate = UnitCreate.partial();

export const Unit = z.strictObject({
  id: Id,
  name: z.string(),
  nameTranslations: StoredTranslations,
  abbreviation: z.string(),
  conversionFactorToMl: z.number().nullable(),
  menuDisplay: UnitMenuDisplay,
  pluralName: z.string().nullable(),
  pluralNameTranslations: StoredTranslations,
  abbreviationTranslations: StoredTranslations,
});

/** A unit in the list of the units page, with the recipes that use it, sorted by name. */
export const UnitListItem = Unit.extend({ cocktails: z.array(CocktailRef) });
