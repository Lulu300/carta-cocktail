import type { ReactNode } from 'react';
import { cx } from '../../components/ui/classNames';
import type { MenuBlockKind } from './useMenuFilter';

interface SectionBlockProps {
  anchorId: string;
  title: string;
  kind: MenuBlockKind;
  /** Children are rows (bottles) shown in a single card, instead of cards of their own. */
  rowsInCard?: boolean;
  children: ReactNode;
}

// Leaves room for the sticky header and toolbar when the section navigation
// scrolls a block to the top of the screen. With large text, the count of a search takes a row
// of the toolbar (MenuSearchBar): the last term adds it to the windows that narrow, in rems.
const SCROLL_MARGIN = cx(
  'scroll-mt-[calc(var(--header-h)+8rem+clamp(0rem,(19rem-100vw)*999,1.5rem))]',
  'sm:scroll-mt-[calc(var(--header-h)+8rem+clamp(0rem,(22rem-100vw)*999,1.5rem))]',
);

const CARD_CLASSES = 'bg-surface border border-line rounded-card overflow-hidden shadow-card';

/** A titled block of the public menu, target of the section navigation. */
export default function SectionBlock({
  anchorId,
  title,
  kind,
  rowsInCard = false,
  children,
}: SectionBlockProps) {
  const content = rowsInCard ? <div className="divide-y divide-line">{children}</div> : children;

  // Bottles grouped by category: the title is the header of the card.
  if (kind === 'category') {
    return (
      <section id={anchorId} className={cx(SCROLL_MARGIN, CARD_CLASSES)}>
        <div className="bg-surface-2 px-4 sm:px-6 py-3 border-b border-line">
          <h2 className="font-serif text-2xl font-semibold wrap-anywhere">{title}</h2>
        </div>
        {content}
      </section>
    );
  }

  return (
    <section
      id={anchorId}
      className={cx(
        SCROLL_MARGIN,
        // Untitled, the items out of every section would read as the end of the last
        // section: a rule sets them apart, unless they are all the search left.
        kind === 'unsectioned' && 'border-t border-line pt-12 first:border-t-0 first:pt-0',
      )}
    >
      {/* Between two brass rules, drawn by the rules-around utility (index.css) */}
      {title && (
        <h2 className="rules-around font-serif text-section font-medium mb-5 sm:mb-6">{title}</h2>
      )}
      {rowsInCard ? <div className={CARD_CLASSES}>{content}</div> : content}
    </section>
  );
}
