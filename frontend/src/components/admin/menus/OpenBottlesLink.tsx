import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

/**
 * The bottles page, where a bottle is checked as aperitif or digestif: what fills a
 * bottle menu, and where its stock is kept up to date.
 */
export default function OpenBottlesLink() {
  const { t } = useTranslation();
  return (
    <Link
      to="/admin/bottles"
      className="font-medium underline underline-offset-2 hover:no-underline rounded-control"
    >
      {t('menus.bottles.openBottles')}
    </Link>
  );
}
