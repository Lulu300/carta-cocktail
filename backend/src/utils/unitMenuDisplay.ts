import type { z } from 'zod';
import type { UnitMenuDisplay } from '../validation/units';

/**
 * How the menu writes a new unit the admin did not set it for: a unit converted to ml keeps its
 * abbreviation ("2 cl"), any other one is written with its name ("2 feuilles").
 */
export function defaultMenuDisplay(
  conversionFactorToMl: number | null | undefined,
): z.output<typeof UnitMenuDisplay> {
  return conversionFactorToMl == null ? 'NAME' : 'ABBREVIATION';
}
