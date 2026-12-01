import { useId } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { CocktailMenu } from '../../../types';

interface CocktailMenusProps {
  menus: CocktailMenu[];
}

/** The menus that list the cocktail, each a link to its editor, with what keeps guests from seeing it there. */
export default function CocktailMenus({ menus }: CocktailMenusProps) {
  const { t } = useTranslation();
  const titleId = useId();

  const notesOf = (menu: CocktailMenu) =>
    [
      menu.isHidden && t('cocktails.menus.hidden'),
      !menu.isPublic && t('cocktails.menus.unpublished'),
    ].filter(Boolean);

  return (
    <section aria-labelledby={titleId} className="space-y-1">
      <h2 id={titleId} className="eyebrow">
        {t('cocktails.menus.title')}
      </h2>
      {menus.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('cocktails.menus.none')}</p>
      ) : (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {menus.map((menu) => {
            const notes = notesOf(menu);
            return (
              <li key={menu.id}>
                <Link
                  to={`/admin/menus/${menu.id}`}
                  className="text-fg underline underline-offset-2 hover:no-underline rounded-control"
                >
                  {menu.name}
                </Link>
                {notes.length > 0 && <span className="text-fg-muted"> ({notes.join(', ')})</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
