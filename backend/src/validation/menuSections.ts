import { z } from 'zod';
import { Id, Position, RequiredText } from './common';
import { CompositionChange, ReadCompositionVersion } from './menuComposition';

export const MenuSectionCreate = z.object({ name: RequiredText });

export const MenuSectionUpdate = z.object({
  name: RequiredText.optional(),
  position: Position.optional(),
});

export const MenuSectionReorder = z.object({
  sectionIds: z.array(Id),
  compositionVersion: ReadCompositionVersion,
});

export const MenuSection = z.strictObject({
  id: Id,
  menuId: Id,
  name: z.string(),
  position: z.number().int(),
});

/** Answer of the creation and of the update of a section. */
export const MenuSectionWrite = MenuSection.extend({ composition: CompositionChange });
