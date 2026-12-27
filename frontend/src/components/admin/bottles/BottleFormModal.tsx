import { useId, useRef, type FormEvent, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../../hooks/useLocalizedName';
import { useCategoryTypeName } from '../../../hooks/useCategoryTypeName';
import type { Bottle, CategoryListItem } from '../../../types';
import Button from '../../ui/Button';
import DateInput from '../../ui/DateInput';
import Field from '../../ui/Field';
import Input from '../../ui/Input';
import Modal from '../../ui/Modal';
import Select from '../../ui/Select';
import FormError, { type FormMutation } from '../FormError';
import type { EntityForm } from '../useEntityForm';
import { clampQuantity, toBottleInput, type BottleForm, type BottleInput } from './bottleForm';

interface UsageCheckboxProps {
  label: string;
  /** What checking it does, read with the box. */
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function UsageCheckbox({ label, hint, checked, onChange }: UsageCheckboxProps) {
  const hintId = useId();
  return (
    <div>
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-describedby={hintId}
          className="size-4 accent-accent"
        />
        <span className="text-sm">{label}</span>
      </label>
      <p id={hintId} className="mt-1 ml-6 text-xs text-fg-muted">
        {hint}
      </p>
    </div>
  );
}

interface BottleFormModalProps {
  entityForm: EntityForm<Bottle, BottleForm>;
  categories: CategoryListItem[];
  mutation: FormMutation;
  /** `duplicate` asks to keep the form open with the same values, for the next identical bottle. */
  onSubmit: (data: BottleInput, duplicate: boolean) => void;
}

export default function BottleFormModal({
  entityForm,
  categories,
  mutation,
  onSubmit,
}: BottleFormModalProps) {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const { categoryTypeLabel } = useCategoryTypeName();
  const { form, setField, editing } = entityForm;
  const remainingId = useId();
  // Lets "save and duplicate" reuse the form submission (and its native validation)
  // while "Save" stays the only submit button, i.e. the one triggered by Enter.
  const submitIntent = useRef<'save' | 'duplicate'>('save');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const data = editing
      ? toBottleInput(form)
      : { ...toBottleInput(form), quantity: form.quantity };
    onSubmit(data, submitIntent.current === 'duplicate');
  };

  const handleSaveAndDuplicate = (event: MouseEvent<HTMLButtonElement>) => {
    submitIntent.current = 'duplicate';
    // requestSubmit() checks required fields and dispatches submit synchronously
    event.currentTarget.form?.requestSubmit();
    submitIntent.current = 'save';
  };

  const categoryLabel = (category: CategoryListItem) => {
    return `${localize(category)} (${categoryTypeLabel(category.type, category.categoryType)})`;
  };

  return (
    <Modal
      open={entityForm.isOpen}
      onClose={entityForm.requestClose}
      title={editing ? t('bottles.edit') : t('bottles.add')}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <fieldset disabled={mutation.isPending} className="space-y-4">
          <Field label={t('bottles.name')} required>
            <Input value={form.name} onChange={(event) => setField('name', event.target.value)} />
          </Field>
          <Field label={t('bottles.category')}>
            <Select
              value={form.categoryId}
              onChange={(event) => setField('categoryId', parseInt(event.target.value))}
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {categoryLabel(category)}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('bottles.capacityMl')}>
              <Input
                type="number"
                min="1"
                value={form.capacityMl}
                onChange={(event) => setField('capacityMl', parseInt(event.target.value) || 0)}
              />
            </Field>
            <Field label={t('bottles.purchasePriceInEuros')}>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={form.purchasePrice}
                onInput={entityForm.onNumberInput}
                onChange={(event) => setField('purchasePrice', event.target.value)}
                placeholder="0.00"
              />
            </Field>
          </div>
          <div>
            <label htmlFor={remainingId} className="block text-sm text-fg-muted mb-1">
              {t('bottles.remainingPercent')}: {form.remainingPercent}%
            </label>
            <input
              id={remainingId}
              type="range"
              min="0"
              max="100"
              value={form.remainingPercent}
              onChange={(event) => setField('remainingPercent', parseInt(event.target.value))}
              className="w-full accent-accent"
            />
          </div>
          <DateInput
            label={t('bottles.openedAt')}
            value={form.openedAt}
            onIncomplete={entityForm.setPendingText}
            onChange={(value) => setField('openedAt', value)}
          />
          <Field label={t('bottles.alcoholPercentage')}>
            <Input
              type="number"
              step="0.1"
              min="0"
              max="100"
              value={form.alcoholPercentage}
              onInput={entityForm.onNumberInput}
              onChange={(event) => setField('alcoholPercentage', event.target.value)}
              placeholder="40"
            />
          </Field>
          <Field label={t('bottles.location')}>
            <Input
              value={form.location}
              onChange={(event) => setField('location', event.target.value)}
              placeholder={t('bottles.locationPlaceholder')}
            />
          </Field>
          <fieldset className="space-y-2">
            <legend className="block text-sm text-fg-muted mb-2">{t('bottles.usage')}</legend>
            <UsageCheckbox
              label={t('bottles.usableAsApero')}
              hint={t('bottles.aperoHint')}
              checked={form.isApero}
              onChange={(checked) => setField('isApero', checked)}
            />
            <UsageCheckbox
              label={t('bottles.usableAsDigestif')}
              hint={t('bottles.digestifHint')}
              checked={form.isDigestif}
              onChange={(checked) => setField('isDigestif', checked)}
            />
          </fieldset>
          {!editing && (
            <Field
              label={t('bottles.quantity')}
              hint={
                form.quantity > 1 ? t('bottles.quantityHint', { count: form.quantity }) : undefined
              }
            >
              <Input
                type="number"
                min="1"
                max="50"
                value={form.quantity}
                onChange={(event) => setField('quantity', clampQuantity(event.target.value))}
              />
            </Field>
          )}
        </fieldset>
        <FormError mutation={mutation} />
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <Button variant="ghost" onClick={entityForm.requestClose}>
            {t('common.cancel')}
          </Button>
          {!editing && (
            <Button
              variant="secondary"
              onClick={handleSaveAndDuplicate}
              disabled={mutation.isSubmitting}
            >
              {t('bottles.saveDuplicate')}
            </Button>
          )}
          <Button type="submit" loading={mutation.isSubmitting}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
