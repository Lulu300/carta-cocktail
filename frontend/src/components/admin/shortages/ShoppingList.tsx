import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Shortage } from '../../../types';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import CopyButton from '../../ui/CopyButton';
import ShoppingListPrint from './ShoppingListPrint';
import ShoppingListRow from './ShoppingListRow';
import { useShoppingList } from './useShoppingList';

/**
 * The button that opens the shopping list, and its panel: what to buy to reach the desired
 * stock, to copy or print. Only the quantities and the names of the categories leave the page.
 */
export default function ShoppingList({ shortages }: { shortages: Shortage[] }) {
  const { t } = useTranslation();
  const id = useId();
  const panelId = `${id}-panel`;
  const titleId = `${id}-title`;
  const [isOpen, setIsOpen] = useState(false);
  const { lines, changeLine } = useShoppingList(shortages);

  const selectedLines = lines.filter((line) => line.selected);
  const invalidLines = selectedLines.filter((line) => !line.isValid);
  const isReady = selectedLines.length > 0 && invalidLines.length === 0;
  const title = t('shortages.shoppingList.title');
  const texts = selectedLines.map(({ name, quantity }) =>
    t('shortages.shoppingList.line', { quantity: Number(quantity), name }),
  );

  /** Why the list can be neither copied nor printed, next to the disabled buttons. */
  const blockedReason = () => {
    if (selectedLines.length === 0) return t('shortages.shoppingList.nothingSelected');
    if (invalidLines.length === 0) return null;
    // Named, as the field to correct may be far up a long list
    return t('shortages.shoppingList.quantitiesToCorrect', {
      names: invalidLines.map(({ name }) => name).join(', '),
    });
  };

  return (
    <>
      <Button
        variant="secondary"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={() => setIsOpen(!isOpen)}
      >
        {t('shortages.shoppingList.open')}
      </Button>
      {isOpen && (
        <Card as="section" id={panelId} aria-labelledby={titleId} className="w-full space-y-4">
          <h2 id={titleId} className="font-serif text-card font-semibold text-fg">
            {title}
          </h2>
          <div className="max-w-prose space-y-2 text-small text-fg-muted">
            <p>{t('shortages.shoppingList.explanation')}</p>
            <p>{t('shortages.shoppingList.stockUnchanged')}</p>
          </div>
          <ul className="max-w-2xl divide-y divide-line">
            {lines.map((line) => (
              <ShoppingListRow
                key={line.categoryId}
                line={line}
                onSelect={(selected) => changeLine(line.categoryId, { selected })}
                onQuantityChange={(quantity) => changeLine(line.categoryId, { quantity })}
              />
            ))}
          </ul>
          {/* Always there, so that screen readers already watch it when the text arrives. */}
          <p role="status" className="break-words text-small text-fg-muted">
            {blockedReason()}
          </p>
          {!navigator.clipboard && (
            <p className="text-small text-fg-muted">
              {t('shortages.shoppingList.copyUnavailable')}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <CopyButton
              text={[title, ...texts].join('\n')}
              copiedMessage={t('shortages.shoppingList.copied')}
              failedMessage={t('shortages.shoppingList.copyFailed')}
              disabled={!isReady}
            >
              {t('shortages.shoppingList.copy')}
            </CopyButton>
            <Button variant="secondary" disabled={!isReady} onClick={() => window.print()}>
              {t('shortages.shoppingList.print')}
            </Button>
          </div>
          <ShoppingListPrint title={title} lines={isReady ? texts : null} />
        </Card>
      )}
    </>
  );
}
