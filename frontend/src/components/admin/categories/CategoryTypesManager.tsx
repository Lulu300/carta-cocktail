import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { CategoryTypeListItem } from '../../../types';
import { CATEGORY_TYPE_COLORS, getDotClasses } from '../../../utils/colors';
import Button from '../../ui/Button';
import Field from '../../ui/Field';
import IconButton from '../../ui/IconButton';
import Input from '../../ui/Input';
import Modal from '../../ui/Modal';
import { cx } from '../../ui/classNames';
import FormError from '../FormError';
import TranslationFields from '../TranslationFields';
import { useConfirmDelete } from '../useConfirmDelete';
import { useCategoryTypeForm } from './useCategoryTypeForm';
import { useCategoryTypeName } from '../../../hooks/useCategoryTypeName';

interface CategoryTypesManagerProps {
  open: boolean;
  onClose: () => void;
  categoryTypes: CategoryTypeListItem[];
}

function categoryCount(categoryType: CategoryTypeListItem): number {
  return categoryType._count.categories;
}

/** Modal listing the category types, with a form to add one or edit the one picked. */
export default function CategoryTypesManager({
  open,
  onClose,
  categoryTypes,
}: CategoryTypesManagerProps) {
  return open ? <CategoryTypesPanel onClose={onClose} categoryTypes={categoryTypes} /> : null;
}

function CategoryTypesPanel({ categoryTypes, onClose }: Omit<CategoryTypesManagerProps, 'open'>) {
  const { t } = useTranslation();
  const { visibleName, localizedName } = useCategoryTypeName();
  const confirmDelete = useConfirmDelete();
  const typeForm = useCategoryTypeForm();
  const { form, setField, editing } = typeForm;
  // A previous update can still disable Save when a deletion is refused.
  // A stored colour may not be in the palette.
  const colorButton = useRef<HTMLButtonElement>(null);
  const focusColor =
    CATEGORY_TYPE_COLORS.find((color) => color === form.color) ?? CATEGORY_TYPE_COLORS[0];

  const handleDelete = async (categoryType: CategoryTypeListItem) => {
    if (await confirmDelete({ kind: 'categoryType', name: localizedName(categoryType) })) {
      typeForm.remove(categoryType.name);
    }
  };

  return (
    <Modal
      open
      onClose={() => typeForm.discard(onClose)}
      title={t('categoryTypes.title')}
      size="lg"
    >
      <div className="space-y-4">
        <ul className="space-y-2">
          {categoryTypes.map((categoryType) => {
            const isUsed = categoryCount(categoryType) > 0;
            return (
              <li
                key={categoryType.name}
                className="flex flex-wrap items-center justify-between gap-2 bg-surface-2 rounded-control px-4 py-2"
              >
                <div className="flex flex-wrap items-center gap-3 [overflow-wrap:anywhere]">
                  <div className={cx('w-4 h-4 rounded-full', getDotClasses(categoryType.color))} />
                  <span className="font-medium">{localizedName(categoryType)}</span>
                  <span className="text-xs text-fg-muted">{visibleName(categoryType.name)}</span>
                  <span className="text-xs text-fg-muted">({categoryCount(categoryType)})</span>
                </div>
                <div className="ml-auto flex items-center gap-1">
                  <IconButton
                    icon="edit"
                    label={t('common.edit')}
                    disabled={typeForm.deleting === categoryType.name}
                    onClick={() => typeForm.discard(() => typeForm.open(categoryType))}
                  />
                  <IconButton
                    icon="delete"
                    variant="danger"
                    label={isUsed ? t('categoryTypes.cannotDelete') : t('common.delete')}
                    disabled={isUsed || typeForm.isSubmitting}
                    onClick={() => handleDelete(categoryType)}
                  />
                </div>
              </li>
            );
          })}
        </ul>

        <form
          key={typeForm.formKey}
          onSubmit={typeForm.submit}
          className="border-t border-line-strong pt-4 space-y-3"
        >
          <h3 className="text-sm font-semibold text-fg-muted">
            {editing ? t('categoryTypes.edit') : t('categoryTypes.add')}
          </h3>
          <fieldset disabled={typeForm.saving} className="space-y-3">
            <Field label={t('categoryTypes.name')} required={!editing}>
              <Input
                autoFocus={!editing && typeForm.formKey > 0}
                value={form.name}
                onChange={(event) => setField('name', event.target.value)}
                disabled={Boolean(editing)}
                placeholder="GARNISH, MIXER..."
                className="uppercase"
              />
            </Field>
            <fieldset>
              <legend className="block text-sm text-fg-muted mb-1">
                {t('categoryTypes.color')}
              </legend>
              <div className="flex gap-2 flex-wrap">
                {CATEGORY_TYPE_COLORS.map((color) => (
                  <button
                    key={color}
                    ref={color === focusColor ? colorButton : undefined}
                    type="button"
                    onClick={() => setField('color', color)}
                    aria-pressed={form.color === color}
                    aria-label={t(`colors.${color}`)}
                    title={t(`colors.${color}`)}
                    className={cx(
                      // motion-safe: Tailwind 4 scales with the `scale` property, which transform-none would not reset.
                      'w-8 h-8 rounded-full transition-all motion-reduce:transition-none',
                      getDotClasses(color),
                      form.color === color
                        ? 'ring-2 ring-fg ring-offset-2 ring-offset-surface motion-safe:scale-110'
                        : 'opacity-60 hover:opacity-100',
                    )}
                  />
                ))}
              </div>
            </fieldset>
            <TranslationFields
              value={form.translations}
              onChange={(translations) => setField('translations', translations)}
              placeholder={form.name}
              defaultOpen={Boolean(editing)}
            />
          </fieldset>
          {/* Changing the draft detaches its save, never the manager's deletion. */}
          <FormError
            mutation={typeForm.mutation}
            detach={typeForm.detach}
            fallbackFocus={colorButton}
          />
          <div className="flex justify-end gap-3">
            {editing && (
              <Button variant="ghost" onClick={() => typeForm.discard(typeForm.resetForm)}>
                {t('common.cancel')}
              </Button>
            )}
            <Button type="submit" loading={typeForm.isSubmitting}>
              {editing ? t('common.save') : t('common.create')}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
