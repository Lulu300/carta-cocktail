import { useTranslation } from 'react-i18next';

/**
 * Shown to the signed-in admin on the public page of an unpublished menu: guests
 * cannot open it, so what the admin sees is a preview. A lazy chunk, out of the
 * guests' first load: it imports nothing else, so that the first load does not
 * list more chunks to preload with it (the info tone of `Alert`).
 */
export default function MenuPreviewBanner() {
  const { t } = useTranslation();
  return (
    <p
      role="status"
      className="mb-6 rounded-control border border-info/30 bg-info/10 px-4 py-3 text-center text-sm text-info print:hidden"
    >
      {t('menus.preview.banner')}
    </p>
  );
}
