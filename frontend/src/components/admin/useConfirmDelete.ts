import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useConfirm } from '../../contexts/ConfirmContext';
import { listNames, menuLabel } from '../../queries/deletionImpact';
import type { DeletionImpact } from '../../types';
import { toast } from '../ui/ToastStore';

/** What the admin may delete: each kind has its own question, which names the item. */
export type DeletedKind =
  | 'category'
  | 'categoryType'
  | 'bottle'
  | 'ingredient'
  | 'unit'
  | 'cocktail'
  | 'menu'
  | 'menuSection';

/** The items menus list: deleting one also removes it from its menus, published ones included. */
type MenuItemKind = Extract<DeletedKind, 'bottle' | 'cocktail'>;

export type DeleteTarget =
  | {
      kind: Exclude<DeletedKind, MenuItemKind>;
      name: string;
      /** What else the deletion does, already translated. */
      consequence?: string;
    }
  | {
      kind: MenuItemKind;
      name: string;
      /** Reads what the deletion would change, to name the menus it removes the item from. */
      loadImpact: () => Promise<DeletionImpact>;
    };

/** "It will be removed from 2 menus: Winter menu (published), Terrace.", or null for none. */
function removedFromMenus(
  t: TFunction,
  kind: MenuItemKind,
  menus: DeletionImpact['menus'],
): string | null {
  if (menus.length === 0) return null;
  const names = listNames(
    t,
    menus.map((menu) => menuLabel(t, menu)),
  );
  return t(`deletion.removedFromMenus.${kind}`, { count: menus.length, names });
}

/**
 * Asks before a deletion, naming the item ("Delete the cocktail “Negroni”?") and what
 * else changes; resolves to true only when the admin confirms. An item that menus list
 * first reads its menus: when that fails, the error is shown and nothing is asked.
 */
export function useConfirmDelete(): (target: DeleteTarget) => Promise<boolean> {
  const confirm = useConfirm();
  const { t } = useTranslation();

  const describeConsequence = async (target: DeleteTarget): Promise<string | null> => {
    if (!('loadImpact' in target)) return target.consequence ?? null;
    const { menus } = await target.loadImpact();
    return removedFromMenus(t, target.kind, menus);
  };

  return async (target) => {
    let consequence: string | null;
    try {
      consequence = await describeConsequence(target);
    } catch (error) {
      toast.error(error);
      return false;
    }
    const question = t(`deletion.confirm.${target.kind}`, { name: target.name });
    return confirm({
      title: t('confirm.deleteTitle'),
      message: consequence ? `${question} ${consequence}` : question,
      confirmLabel: t('common.delete'),
      tone: 'danger',
    });
  };
}
