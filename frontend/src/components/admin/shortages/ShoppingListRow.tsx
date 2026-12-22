import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/classNames';
import Input from '../../ui/Input';
import type { ShoppingListLine } from './useShoppingList';

interface ShoppingListRowProps {
  line: ShoppingListLine;
  onSelect: (selected: boolean) => void;
  onQuantityChange: (quantity: string) => void;
}

export default function ShoppingListRow({
  line,
  onSelect,
  onQuantityChange,
}: ShoppingListRowProps) {
  const { t } = useTranslation();
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const hasError = line.selected && !line.isValid;

  return (
    <li className="py-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={line.selected}
              onChange={(event) => onSelect(event.target.checked)}
              className="size-5 shrink-0 accent-accent"
            />
            <span className="min-w-0 break-words font-medium text-fg">{line.name}</span>
          </label>
          <p id={hintId} className="ml-8 text-meta text-fg-muted">
            {t('shortages.shoppingList.missing', {
              count: line.missing,
              suggested: line.suggested,
            })}
          </p>
        </div>
        <div className="w-20 shrink-0">
          <Input
            type="number"
            inputMode="numeric"
            min="1"
            step="1"
            aria-label={t('shortages.shoppingList.quantity', { name: line.name })}
            aria-describedby={cx(hintId, hasError && errorId)}
            aria-invalid={hasError || undefined}
            disabled={!line.selected}
            value={line.quantity}
            onChange={(event) => onQuantityChange(event.target.value)}
            className="min-h-11 tabular-nums"
          />
        </div>
      </div>
      {hasError && (
        <p id={errorId} className="mt-1 ml-8 text-xs text-danger">
          {t('shortages.shoppingList.invalidQuantity')}
        </p>
      )}
    </li>
  );
}
