import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

const PRINT_ID = 'shopping-list-print';

// Printed alone, on the paper of the printer: index.css sets the small cards of the recipes for
// every page. Written here, these rules only apply while the panel of the list is open. The dark
// color scheme of the admin would fill the margins with black when the backgrounds are printed.
const PRINT_STYLES = `
@media print {
  @page { size: auto; margin: 1.5cm; }
  :root { color-scheme: light; }
  body { overflow: visible !important; }
  body > :not(#${PRINT_ID}) { display: none !important; }
}
`;

interface ShoppingListPrintProps {
  title: string;
  /** The very lines that are copied, or null while there is no valid list to print. */
  lines: string[] | null;
}

/**
 * What the browser prints while the panel is open, invisible on screen. Without a valid list, a
 * short notice still replaces the page: its bottles and their locations must not come out of the
 * printer in place of the list.
 */
export default function ShoppingListPrint({ title, lines }: ShoppingListPrintProps) {
  const { t } = useTranslation();
  return createPortal(
    <section id={PRINT_ID} className="hidden print:block">
      <style>{PRINT_STYLES}</style>
      {lines ? (
        <>
          <h1 className="mb-4 font-serif text-2xl font-semibold">{title}</h1>
          <ul className="space-y-2 text-base">
            {lines.map((line, index) => (
              // Two categories may share a translated name: the text alone is not a key.
              <li key={index} className="break-words break-inside-avoid">
                {line}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-base">{t('shortages.shoppingList.notReadyToPrint')}</p>
      )}
    </section>,
    document.body,
  );
}
