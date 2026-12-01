import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCancelConfirm } from '../../contexts/ConfirmContext';
import { menuLabel } from '../../queries/deletionImpact';
import { textLinkClasses } from '../ui/classNames';
import { bottleEditPath } from './bottles/bottleLinks';
import type { DeletionImpact } from '../../types';

/**
 * The cocktails, bottles and menus a forced deletion changes, shown before the admin
 * confirms it. A recipe or a bottle links to its editor, to change it first: leaving the
 * page cancels the deletion.
 */
export default function DeletionImpactList({ impact }: { impact: DeletionImpact }) {
  const { t } = useTranslation();
  const cancel = useCancelConfirm();
  const { cocktails, bottles, menus } = impact;

  return (
    <div className="space-y-3">
      {cocktails.length > 0 && (
        <div>
          <p className="font-medium">
            {t('deletion.forced.cocktails', { count: cocktails.length })}
          </p>
          <ul className="mt-1 list-disc pl-5">
            {cocktails.map((cocktail) => (
              <li key={cocktail.id}>
                <Link
                  to={`/admin/cocktails/${cocktail.id}`}
                  onClick={cancel}
                  className={textLinkClasses}
                >
                  {t('deletion.forced.cocktailLines', {
                    name: cocktail.name,
                    count: cocktail.removedLines,
                  })}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {bottles.length > 0 && (
        <div>
          <p className="font-medium">{t('deletion.forced.bottles', { count: bottles.length })}</p>
          <ul className="mt-1 list-disc pl-5">
            {bottles.map((bottle) => (
              <li key={bottle.id}>
                <Link to={bottleEditPath(bottle.id)} onClick={cancel} className={textLinkClasses}>
                  {bottle.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {menus.length > 0 && (
        <div>
          <p className="font-medium">{t('deletion.forced.menus', { count: menus.length })}</p>
          <ul className="mt-1 list-disc pl-5">
            {menus.map((menu) => (
              <li key={menu.id}>{menuLabel(t, menu)}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
