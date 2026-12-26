import { menuSections as menuSectionsApi } from '../../../services/api';
import type { MenuDetail, MenuSection, MenuSectionWrite } from '../../../types';
import { updateMenu, useMenuMutation, type MenuMutation } from './useMenuMutation';

interface SectionRename {
  id: number;
  name: string;
}

export interface MenuSectionsMutations {
  create: MenuMutation<string, MenuSectionWrite>;
  rename: MenuMutation<SectionRename>;
  remove: MenuMutation<number>;
}

function withSections(
  menu: MenuDetail,
  update: (sections: MenuSection[]) => MenuSection[],
): MenuDetail {
  return { ...menu, sections: update(menu.sections) };
}

/** Items of a deleted section move out of any section, as the database does (onDelete: SetNull). */
function withoutSection<T extends { menuSectionId: number | null }>(items: T[], sectionId: number) {
  return items.map((item) =>
    item.menuSectionId === sectionId ? { ...item, menuSectionId: null } : item,
  );
}

/** Changes to one section of a menu, saved at once; its order goes through `moveSection`. */
export function useMenuSections(menuId: number): MenuSectionsMutations {
  const create = useMenuMutation<string, MenuSectionWrite>({
    menuId,
    errorFeedback: 'dialog',
    // Not shown before the server answers: the new section needs its id.
    mutationFn: (name) => menuSectionsApi.create(menuId, { name }),
    applyConfirmed: (state, _name, { id, name, position }) =>
      updateMenu(state, (menu) =>
        withSections(menu, (sections) => [...sections, { id, menuId, name, position }]),
      ),
  });

  const rename = useMenuMutation<SectionRename>({
    menuId,
    mutationFn: ({ id, name }) => menuSectionsApi.update(id, { name }),
    applyOptimistic: (state, { id, name }) =>
      updateMenu(state, (menu) =>
        withSections(menu, (sections) =>
          sections.map((section) => (section.id === id ? { ...section, name } : section)),
        ),
      ),
  });

  const remove = useMenuMutation<number>({
    menuId,
    mutationFn: (id) => menuSectionsApi.delete(id),
    applyOptimistic: (state, id) =>
      updateMenu(state, (menu) => ({
        ...withSections(menu, (sections) => sections.filter((section) => section.id !== id)),
        cocktails: withoutSection(menu.cocktails, id),
        bottles: withoutSection(menu.bottles, id),
      })),
  });

  return { create, rename, remove };
}
