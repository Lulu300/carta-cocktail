import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { publicApi } from '../../services/api';
import {
  isConvertible,
  getAllConversions,
  formatUnitQuantity,
  roundQuantity,
} from '../../utils/unitConverter';
import type { Unit } from '../../types';
import { cx } from './classNames';
import Icon from './Icon';
import { useDisclosure } from './useDisclosure';

interface UnitConverterProps {
  quantity: number;
  unit: Unit;
}

export default function UnitConverter({ quantity, unit: currentUnit }: UnitConverterProps) {
  const { t, i18n } = useTranslation();
  const original = formatUnitQuantity(quantity, currentUnit, i18n.language);
  const formatConversion = (value: number, unit: Unit) =>
    formatUnitQuantity(roundQuantity(value, unit), unit, i18n.language);
  const { isOpen, closeAndFocusTrigger, panelId, containerRef, handleKeyDown, triggerProps } =
    useDisclosure();
  const [units, setUnits] = useState<Unit[]>([]);
  const [selectedUnitId, setSelectedUnitId] = useState<number | null>(null);
  const canConvert = isConvertible(currentUnit);

  // The units to convert into: only a unit converted to ml needs them
  useEffect(() => {
    if (!canConvert) return;
    publicApi
      .listUnits()
      .then(setUnits)
      .catch(() => {});
  }, [canConvert]);

  const conversions = getAllConversions(quantity, currentUnit, units);
  if (conversions.length === 0) return <span>{original}</span>;

  const selected = conversions.find(({ unit }) => unit.id === selectedUnitId);
  const handleUnitSelect = (id: number | null) => {
    setSelectedUnitId(id);
    closeAndFocusTrigger();
  };

  return (
    <div className="relative inline-block" ref={containerRef} onKeyDown={handleKeyDown}>
      <button
        {...triggerProps}
        className="inline-flex items-center gap-1 font-semibold tabular-nums cursor-pointer hover:text-fg-soft transition-colors"
      >
        <span>{selected ? formatConversion(selected.quantity, selected.unit) : original}</span>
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
          className="absolute left-0 top-full mt-1 w-48 bg-surface border border-line-strong rounded-control shadow-lg overflow-hidden z-50 font-normal print:hidden"
        >
          {/* Original value */}
          <div className="px-3 py-2 bg-surface-2 border-b border-line">
            <div className="text-xs text-fg-muted mb-1">{t('public.originalUnit')}</div>
            <button
              type="button"
              onClick={() => handleUnitSelect(null)}
              aria-pressed={!selected}
              className={cx(
                'w-full text-left text-sm',
                selected ? 'text-fg-soft hover:text-fg' : 'text-fg font-semibold',
              )}
            >
              {original}
              {!selected && (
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
              const isSelected = selectedUnitId === conv.unit.id;
              return (
                <button
                  key={conv.unit.id}
                  type="button"
                  onClick={() => handleUnitSelect(conv.unit.id)}
                  aria-pressed={isSelected}
                  className={cx(
                    'w-full text-left px-3 py-2 text-sm transition-colors flex items-center justify-between',
                    isSelected
                      ? 'bg-surface-2 text-fg font-semibold'
                      : 'text-fg-soft hover:bg-surface-2',
                  )}
                >
                  <span>{formatConversion(conv.quantity, conv.unit)}</span>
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
