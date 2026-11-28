import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { publicApi } from '../../services/api';
import { isConvertible, getAllConversions, formatQuantity } from '../../utils/unitConverter';
import type { Unit } from '../../types';
import { cx } from './classNames';
import Icon from './Icon';
import { useDisclosure } from './useDisclosure';

interface UnitConverterProps {
  quantity: number;
  unit: string; // abbreviation
}

export default function UnitConverter({ quantity, unit: unitAbbr }: UnitConverterProps) {
  const { t, i18n } = useTranslation();
  const format = (value: number) => formatQuantity(value, i18n.language);
  const { isOpen, closeAndFocusTrigger, panelId, containerRef, handleKeyDown, triggerProps } =
    useDisclosure();
  const [units, setUnits] = useState<Unit[]>([]);
  const [selectedUnit, setSelectedUnit] = useState<Unit | null>(null);
  const [selectedQuantity, setSelectedQuantity] = useState(quantity);

  // Fetch units on mount
  useEffect(() => {
    publicApi
      .listUnits()
      .then(setUnits)
      .catch(() => {});
  }, []);

  // Find the current unit object
  const currentUnit = units.find((u) => u.abbreviation === unitAbbr);

  const canConvert = currentUnit && isConvertible(currentUnit);

  if (!currentUnit || !canConvert) {
    // Non-convertible units or units not loaded yet
    return (
      <span>
        {format(quantity)} {unitAbbr}
      </span>
    );
  }

  const conversions = getAllConversions(quantity, currentUnit, units);

  const handleUnitSelect = (newUnit: Unit, convertedQuantity: number) => {
    setSelectedUnit(newUnit);
    setSelectedQuantity(convertedQuantity);
    closeAndFocusTrigger();
  };

  const handleReset = () => {
    setSelectedUnit(currentUnit);
    setSelectedQuantity(quantity);
    closeAndFocusTrigger();
  };

  const isChanged = selectedUnit !== null && selectedUnit.id !== currentUnit.id;
  const displayUnit = selectedUnit || currentUnit;

  return (
    <div className="relative inline-block" ref={containerRef} onKeyDown={handleKeyDown}>
      <button
        {...triggerProps}
        className="inline-flex items-center gap-1 font-semibold tabular-nums cursor-pointer hover:text-fg-soft transition-colors"
      >
        <span>
          {format(selectedQuantity)} {displayUnit.abbreviation}
        </span>
        <Icon
          name="chevron-down"
          // The chevron alone tells the quantity converts: muted, as the quantities stay in fg.
          className={cx(
            'size-3 text-fg-muted transition-transform motion-reduce:transition-none print:hidden',
            isOpen && 'rotate-180',
          )}
        />
      </button>

      {isOpen && (
        <div
          id={panelId}
          className="absolute left-0 top-full mt-1 w-48 bg-surface border border-line-strong rounded-control shadow-lg overflow-hidden z-50 font-normal"
        >
          {/* Original value */}
          <div className="px-3 py-2 bg-surface-2 border-b border-line">
            <div className="text-xs text-fg-muted mb-1">{t('public.originalUnit')}</div>
            <button
              type="button"
              onClick={handleReset}
              aria-pressed={!isChanged}
              className={cx(
                'w-full text-left text-sm',
                isChanged ? 'text-fg-soft hover:text-fg' : 'text-fg font-semibold',
              )}
            >
              {format(quantity)} {currentUnit.abbreviation}
              {!isChanged && (
                <span aria-hidden="true" className="ml-2">
                  ✓
                </span>
              )}
            </button>
          </div>

          {/* Conversions */}
          <div className="py-1">
            <div className="px-3 py-1 text-xs text-fg-muted">{t('public.convertTo')}</div>
            {conversions.map((conv) => {
              const isSelected = selectedUnit?.id === conv.unit.id;
              return (
                <button
                  key={conv.unit.id}
                  type="button"
                  onClick={() => handleUnitSelect(conv.unit, conv.quantity)}
                  aria-pressed={isSelected}
                  className={cx(
                    'w-full text-left px-3 py-2 text-sm transition-colors flex items-center justify-between',
                    isSelected
                      ? 'bg-surface-2 text-fg font-semibold'
                      : 'text-fg-soft hover:bg-surface-2',
                  )}
                >
                  <span>
                    {format(conv.quantity)} {conv.unit.abbreviation}
                  </span>
                  {isSelected && (
                    <span aria-hidden="true" className="text-accent">
                      ✓
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
