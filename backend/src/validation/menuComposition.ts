import { z } from 'zod';
import { MessageResponse } from './common';

/**
 * Version of the composition of a menu: its sections and its items, with their order, section
 * and visibility. Opaque: a client sends back the one it read, and never makes one up.
 */
export const CompositionVersion = z.string().min(1);

/** The version a client read with the composition it is about to replace or to sort. */
export const ReadCompositionVersion = CompositionVersion.describe(
  'The `compositionVersion` read with the menu (`getMenu`), in the same answer as the composition this request replaces or sorts.',
);

/**
 * What a write did to the version. A client whose own version is `previousVersion` missed no
 * change, and goes on with `version`. Any other client must read the menu again.
 */
export const CompositionChange = z.strictObject({
  previousVersion: CompositionVersion,
  version: CompositionVersion,
});

/** Answer of a write of the composition that returns no row. */
export const CompositionMessageResponse = MessageResponse.extend({
  composition: CompositionChange,
});

/** `details.reason` of a refused write, which tells it apart from the other 400 and 409. */
export const COMPOSITION_REFUSALS = {
  missing: 'compositionVersionMissing',
  stale: 'compositionVersionStale',
} as const;
