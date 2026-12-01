import { z } from 'zod';
import { CocktailRef, Id, RequiredText, StoredTranslations, Translations } from './common';

// null: the unit cannot be converted to ml (piece, leaf...)
export const ConversionFactorToMl = z.number().nonnegative().nullable();

export const UnitCreate = z.object({
  name: RequiredText,
  abbreviation: RequiredText,
  conversionFactorToMl: ConversionFactorToMl.optional(),
  nameTranslations: Translations.optional(),
});

export const UnitUpdate = UnitCreate.partial();

export const Unit = z.strictObject({
  id: Id,
  name: z.string(),
  nameTranslations: StoredTranslations,
  abbreviation: z.string(),
  conversionFactorToMl: z.number().nullable(),
});

/** A unit in the list of the units page, with the recipes that use it, sorted by name. */
export const UnitListItem = Unit.extend({ cocktails: z.array(CocktailRef) });
