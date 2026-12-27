import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { menus as menusApi } from '../../../services/api';
import { useUnsavedChanges } from '../../../hooks/useUnsavedChanges';
import { updateMenu, useMenuMutation } from './useMenuMutation';
import type { MenuRow } from '../../../types';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Field from '../../ui/Field';
import Input from '../../ui/Input';
import Textarea from '../../ui/Textarea';
import ToggleSwitch from '../../ui/ToggleSwitch';
import { toSlug } from './menuSlug';

interface MenuInfoValues {
  name: string;
  slug: string;
  description: string;
  isPublic: boolean;
}

type MenuInfoField = keyof MenuInfoValues;

interface MenuInfoFormProps {
  menu: MenuRow;
  /** Shown read-only and never sent, e.g. the slug of a system menu. */
  lockedFields?: MenuInfoField[];
}

function initialValues(menu: MenuRow): MenuInfoValues {
  return {
    name: menu.name,
    slug: menu.slug,
    description: menu.description ?? '',
    isPublic: menu.isPublic,
  };
}

function withoutFields(values: MenuInfoValues, fields: MenuInfoField[]): Partial<MenuInfoValues> {
  return Object.fromEntries(
    Object.entries(values).filter(([field]) => !fields.includes(field as MenuInfoField)),
  );
}

/**
 * Name, slug, description and publication of a menu: free text, so saved with
 * a button, unlike the composition of the menu.
 */
export default function MenuInfoForm({ menu, lockedFields = [] }: MenuInfoFormProps) {
  const { t } = useTranslation();
  // Kept apart from the menu: a refetch after a composition change must not erase a draft.
  const [values, setValues] = useState(() => initialValues(menu));
  const [baseline, setBaseline] = useState(values);
  useUnsavedChanges(
    Object.entries(values).some(([field, value]) => baseline[field as MenuInfoField] !== value),
    values,
  );

  // Queue with composition changes, but only a successful info write advances this baseline.
  const saving = useRef(false);
  const save = useMenuMutation<MenuInfoValues, MenuRow>({
    menuId: menu.id,
    mutationFn: async (submitted) => {
      const result = await menusApi.update(menu.id, withoutFields(submitted, lockedFields));
      const saved = initialValues(result);
      setBaseline(saved);
      setValues((current) => (current === submitted ? saved : current));
      return result;
    },
    applyConfirmed: (state, _submitted, { name, slug, description, isPublic }) =>
      updateMenu(state, (menu) => ({ ...menu, name, slug, description, isPublic })),
    successMessage: 'menus.updated',
  });

  const isLocked = (field: MenuInfoField) => lockedFields.includes(field);

  const setField = <K extends MenuInfoField>(field: K, value: MenuInfoValues[K]) => {
    setValues((current) => (current[field] === value ? current : { ...current, [field]: value }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    save.mutate(values, {
      onSettled: () => {
        saving.current = false;
      },
    });
  };

  return (
    <Card as="section" className="mb-6">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label={t('menus.name')} required>
            <Input value={values.name} onChange={(event) => setField('name', event.target.value)} />
          </Field>
          <Field
            label={t('menus.slug')}
            hint={isLocked('slug') ? t('menus.slugLocked') : undefined}
          >
            <Input
              value={values.slug}
              onChange={(event) => setField('slug', toSlug(event.target.value))}
              readOnly={isLocked('slug')}
              required={!isLocked('slug')}
            />
          </Field>
        </div>
        <Field label={t('menus.description')}>
          <Textarea
            value={values.description}
            onChange={(event) => setField('description', event.target.value)}
            rows={2}
            className="resize-none"
          />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ToggleSwitch
              checked={values.isPublic}
              onChange={(isPublic) => setField('isPublic', isPublic)}
              label={t('menus.isPublic')}
            />
            {/* An unpublished menu opens as a preview, which only the admin can see. */}
            <a
              href={`/menu/${menu.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-info hover:underline"
              title={menu.isPublic ? undefined : t('menus.preview.title')}
            >
              {menu.isPublic ? `/menu/${menu.slug}` : t('menus.preview.open')}
            </a>
          </div>
          <Button type="submit" loading={save.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
