import { createPortal } from 'react-dom';

const SHEET_ID = 'shopping-list-sheet';

// The sheet is printed alone, on the paper of the printer: index.css sets the small cards of the
// recipes for every page. Written here, these rules only apply while there is a list to print.
const PRINT_STYLES = `
@media print {
  @page { size: auto; margin: 1.5cm; }
  body { overflow: visible !important; }
  body > :not(#${SHEET_ID}) { display: none !important; }
}
`;

interface ShoppingListSheetProps {
  title: string;
  /** The very lines that are copied: nothing else of the stock reaches the paper. */
  lines: string[];
}

/** The printed shopping list, invisible on screen. */
export default function ShoppingListSheet({ title, lines }: ShoppingListSheetProps) {
  return createPortal(
    <section id={SHEET_ID} className="hidden print:block">
      <style>{PRINT_STYLES}</style>
      <h1 className="mb-4 font-serif text-2xl font-semibold">{title}</h1>
      <ul className="space-y-2 text-base">
        {lines.map((line, index) => (
          // Two categories may share a translated name: the text alone is not a key.
          <li key={index} className="break-words break-inside-avoid">
            {line}
          </li>
        ))}
      </ul>
    </section>,
    document.body,
  );
}
