import type { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { isModifiedClick } from '../../utils/linkClick';

/**
 * Id of the `<main>` element the skip link jumps to. Give that element
 * `tabIndex={-1}` too, so the link moves the focus there, not only the scroll.
 */
export const MAIN_CONTENT_ID = 'main-content';

// A native fragment navigation would add an entry with no router key or
// return state. Keep this page's history entry while jumping to its content.
function skipHeader(event: MouseEvent<HTMLAnchorElement>) {
  const main = document.getElementById(MAIN_CONTENT_ID);
  if (!main || isModifiedClick(event)) return;
  event.preventDefault();
  window.history.replaceState(window.history.state, '', event.currentTarget.hash);
  main.focus({ preventScroll: true });
  main.scrollIntoView();
}

/**
 * First focusable element of a layout: lets a keyboard user jump over the header
 * and navigation. Hidden until it receives the focus, and never printed.
 */
export default function SkipLink() {
  const { t } = useTranslation();
  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      onClick={skipHeader}
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:rounded-control focus:bg-accent focus:text-on-accent focus:font-semibold print:hidden"
    >
      {t('nav.skipToContent')}
    </a>
  );
}
