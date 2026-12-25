import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { MenuSection } from '../../../types';
import IconButton from '../../ui/IconButton';
import { cx, focusRingClasses } from '../../ui/classNames';
import ReorderButtons from './ReorderButtons';
import SectionSelect from './SectionSelect';

export interface RowMove {
  onUp: () => void;
  onDown: () => void;
  disableUp: boolean;
  disableDown: boolean;
}

interface MenuItemRowProps {
  /** Name of the item, for the accessible names of its buttons. */
  label: string;
  /** Name and badges of the item. */
  children: ReactNode;
  /** Extra information shown before the visibility button. */
  details?: ReactNode;
  isHidden: boolean;
  onToggleHidden: () => void;
  sections: MenuSection[];
  sectionId: number | null;
  onSectionChange: (sectionId: number | null) => void;
  move: RowMove;
  /** Left out when the item cannot be removed from this menu. */
  onRemove?: () => void;
  /** Disables every action, e.g. while the item waits for its id from the server. */
  disabled?: boolean;
}

/** One item (a cocktail or a group of bottles) of a menu, with its actions. */
export default function MenuItemRow({
  label,
  children,
  details,
  isHidden,
  onToggleHidden,
  sections,
  sectionId,
  onSectionChange,
  move,
  onRemove,
  disabled = false,
}: MenuItemRowProps) {
  const { t } = useTranslation();
  const visibility = t(isHidden ? 'menus.hidden' : 'menus.visible');
  const toggleAction = t(isHidden ? 'menus.showItem' : 'menus.hideItem', { name: label });

  return (
    <li
      className={cx(
        'flex flex-wrap items-center gap-x-3 gap-y-2 p-3 rounded-control border',
        // The admin still reads and edits a hidden item: dashes set it apart, never an opacity,
        // which would take its texts under the minimum contrast.
        isHidden ? 'border-dashed border-line-strong bg-surface' : 'border-line bg-surface-2',
      )}
    >
      <ReorderButtons
        label={label}
        onUp={move.onUp}
        onDown={move.onDown}
        disableUp={disabled || move.disableUp}
        disableDown={disabled || move.disableDown}
      />
      <div className="flex-1 min-w-0">{children}</div>
      {/* On a phone the settings go to a second line, under the name, so the row never overflows. */}
      <div className="flex items-center gap-3 max-sm:w-full">
        {sections.length > 0 && (
          <SectionSelect
            value={sectionId}
            sections={sections}
            onChange={onSectionChange}
            label={label}
            disabled={disabled}
            className="min-w-0 max-sm:flex-1"
          />
        )}
        {details}
        <button
          type="button"
          onClick={onToggleHidden}
          disabled={disabled}
          // Starts with the text shown, by which voice control finds the button (WCAG 2.5.3)
          aria-label={`${visibility}, ${toggleAction}`}
          className={cx(
            'text-xs px-2.5 py-1 rounded-full disabled:opacity-50',
            isHidden ? 'border border-line-strong text-fg-muted' : 'bg-surface-2 text-fg',
            focusRingClasses,
          )}
        >
          {visibility}
        </button>
        {onRemove && (
          <IconButton
            icon="close"
            variant="danger"
            label={t('menus.removeItem', { name: label })}
            onClick={onRemove}
            disabled={disabled}
          />
        )}
      </div>
    </li>
  );
}
