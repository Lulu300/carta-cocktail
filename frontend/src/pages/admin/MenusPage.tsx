import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSort } from '../../hooks/useSort';
import { usePagination } from '../../hooks/usePagination';
import { menus as menusApi } from '../../services/api';
import {
  MENU_TYPES,
  type MenuCreateInput,
  type MenuOverview,
  type MenuRow,
  type MenuType,
} from '../../types';
import { qk } from '../../queries/keys';
import { useMenus } from '../../queries/menus';
import { useCrudMutations } from '../../queries/crud';
import { getBadgeClasses } from '../../utils/colors';
import { foldSearchText } from '../../utils/foldSearchText';
import { isBottleMenu } from '../../utils/menuType';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import Field from '../../components/ui/Field';
import Icon from '../../components/ui/Icon';
import IconButton from '../../components/ui/IconButton';
import Input from '../../components/ui/Input';
import Modal from '../../components/ui/Modal';
import SearchInput from '../../components/ui/SearchInput';
import Select from '../../components/ui/Select';
import Textarea from '../../components/ui/Textarea';
import ToggleSwitch from '../../components/ui/ToggleSwitch';
import { cx, focusRingClasses } from '../../components/ui/classNames';
import DataTable, { type Column } from '../../components/admin/DataTable';
import FormError from '../../components/admin/FormError';
import { useConfirmDelete } from '../../components/admin/useConfirmDelete';
import { useEntityForm } from '../../components/admin/useEntityForm';
import { menuEditorPath } from '../../components/admin/menus/bottleMenuType';
import { isSystemMenu } from '../../components/admin/menus/isSystemMenu';
import { toSlug } from '../../components/admin/menus/menuSlug';
import PageContainer from '../../components/admin/PageContainer';
import PageTitle from '../../components/admin/PageTitle';

interface MenuForm {
  name: string;
  slug: string;
  description: string;
  isPublic: boolean;
  /** Fixed at the creation: the backend refuses to change it later. */
  type: MenuType;
}

const EMPTY_MENU_FORM: MenuForm = {
  name: '',
  slug: '',
  description: '',
  isPublic: false,
  type: 'COCKTAILS',
};

const TYPE_BADGES: Record<MenuType, { labelKey: string; color: string }> = {
  COCKTAILS: { labelKey: 'menus.types.cocktails', color: 'purple' },
  APEROS: { labelKey: 'menus.types.aperos', color: 'yellow' },
  DIGESTIFS: { labelKey: 'menus.types.digestifs', color: 'orange' },
};

function isMenuType(value: string): value is MenuType {
  return (MENU_TYPES as readonly string[]).includes(value);
}

/** What a menu holds, as guests count it on the home page, then what they do not see. */
function MenuContent({ menu }: { menu: MenuOverview }) {
  const { t } = useTranslation();
  const kind = isBottleMenu(menu) ? 'bottles' : 'cocktails';
  const visible = menu.visibleCount[kind];
  const notShown = menu._count[kind] - visible;
  return (
    <>
      {kind === 'bottles'
        ? t('menus.bottleCount', { count: visible })
        : t('menus.cocktailCount', { count: visible })}
      {notShown > 0 && ` · ${t(`menus.notShown.${kind}`, { count: notShown })}`}
    </>
  );
}

export default function MenusPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const confirmDelete = useConfirmDelete();
  const menusQuery = useMenus();
  const menuForm = useEntityForm<MenuOverview, MenuForm>(() => EMPTY_MENU_FORM);
  const { create, remove } = useCrudMutations<MenuCreateInput, MenuRow>({
    formErrorFeedback: 'dialog',
    createDraft: menuForm.formKey,
    key: qk.menus,
    api: menusApi,
    // The cocktail editor lists the menus of its cocktail.
    invalidates: [qk.cocktails],
    messages: { created: 'menus.created', deleted: 'menus.deleted' },
  });
  const { form, setField } = menuForm;
  const [search, setSearch] = useState('');

  const filteredMenus = useMemo(() => {
    const query = foldSearchText(search.trim());
    const menus = menusQuery.data ?? [];
    if (!query) return menus;
    return menus.filter(
      (menu) =>
        foldSearchText(menu.name).includes(query) || foldSearchText(menu.slug).includes(query),
    );
  }, [menusQuery.data, search]);

  const typeLabel = useCallback((menu: MenuOverview) => t(TYPE_BADGES[menu.type].labelKey), [t]);
  const sort = useSort<MenuOverview>(filteredMenus, undefined, 'asc', { type: typeLabel });
  const pagination = usePagination(sort.sortedItems);

  // A new menu is empty: its editor opens at once.
  const editor = useRef<string | undefined>(undefined);
  useEffect(() => {
    // Wait until the closed form has unregistered before requesting navigation.
    if (!menuForm.isOpen && editor.current) {
      void navigate(editor.current);
      editor.current = undefined;
    }
  }, [menuForm.isOpen, navigate]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate(form, {
      onSuccess: (menu) => {
        editor.current = menuEditorPath(menu);
        menuForm.close();
      },
    });
  };

  const handleDelete = async (menu: MenuOverview) => {
    if (await confirmDelete({ kind: 'menu', name: menu.name })) remove.mutate(menu.id);
  };

  const columns: Column<MenuOverview>[] = [
    {
      key: 'name',
      header: t('menus.name'),
      sortable: true,
      className: 'font-medium',
      render: (menu) => (
        <>
          <Link
            to={menuEditorPath(menu)}
            className={cx('text-fg underline-offset-4 hover:underline', focusRingClasses)}
          >
            {menu.name}
          </Link>
          {isSystemMenu(menu) && (
            <span className="block text-xs font-normal text-fg-muted">{t('menus.default')}</span>
          )}
        </>
      ),
    },
    {
      key: 'type',
      header: t('menus.type'),
      sortable: true,
      render: (menu) => (
        <span
          className={cx(
            'px-2 py-0.5 rounded-full text-xs font-medium',
            getBadgeClasses(TYPE_BADGES[menu.type].color),
          )}
        >
          {typeLabel(menu)}
        </span>
      ),
    },
    {
      key: 'slug',
      header: t('menus.slug'),
      sortable: true,
      className: 'text-fg-muted',
      // An unpublished menu opens as a preview, which only the admin can see.
      render: (menu) => (
        <a
          href={`/menu/${menu.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className={cx('underline underline-offset-4 hover:text-fg', focusRingClasses)}
          title={menu.isPublic ? t('menus.publicUrl') : t('menus.preview.title')}
        >
          {`/menu/${menu.slug}`}
        </a>
      ),
    },
    {
      key: 'isPublic',
      header: t('menus.isPublic'),
      sortable: true,
      render: (menu) =>
        menu.isPublic ? (
          <Badge tone="accent">{t('common.yes')}</Badge>
        ) : (
          <Badge>{t('common.no')}</Badge>
        ),
    },
    {
      key: 'content',
      header: t('menus.content'),
      className: 'text-fg-muted',
      render: (menu) => <MenuContent menu={menu} />,
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      render: (menu) => (
        <div className="flex items-center justify-end gap-1">
          <Link
            to={menuEditorPath(menu)}
            aria-label={t('common.edit')}
            title={t('common.edit')}
            className={cx(
              'inline-flex items-center justify-center min-w-11 min-h-11 rounded-control text-fg-soft hover:text-fg hover:bg-surface-2',
              focusRingClasses,
            )}
          >
            <Icon name="edit" />
          </Link>
          {!isSystemMenu(menu) && (
            <IconButton
              icon="delete"
              label={t('common.delete')}
              variant="danger"
              onClick={() => handleDelete(menu)}
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <PageContainer width="list">
      <div className="flex items-center justify-between mb-6">
        <PageTitle>{t('menus.title')}</PageTitle>
        <Button onClick={() => menuForm.open()}>{t('menus.add')}</Button>
      </div>
      <SearchInput
        value={search}
        onChange={setSearch}
        label={t('menus.search')}
        className="max-w-sm mb-4"
      />
      <DataTable
        columns={columns}
        rows={pagination.paginatedItems}
        getRowKey={(menu) => menu.id}
        sort={sort}
        pagination={pagination}
        isLoading={menusQuery.isPending}
        isError={menusQuery.isError}
        onRetry={() => menusQuery.refetch()}
        emptyLabel={t('common.noResults')}
        isFiltered={search.trim() !== ''}
      />
      <Modal open={menuForm.isOpen} onClose={menuForm.requestClose} title={t('menus.add')}>
        <form onSubmit={handleSubmit} className="space-y-4">
          <fieldset disabled={create.isPending} className="space-y-4">
            <Field label={t('menus.name')} required>
              <Input value={form.name} onChange={(event) => setField('name', event.target.value)} />
            </Field>
            <Field label={t('menus.slug')} required>
              <Input
                value={form.slug}
                onChange={(event) => setField('slug', toSlug(event.target.value))}
              />
            </Field>
            <Field label={t('menus.type')} hint={t('menus.typeHint')}>
              <Select
                value={form.type}
                onChange={(event) => {
                  if (isMenuType(event.target.value)) setField('type', event.target.value);
                }}
              >
                {MENU_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(TYPE_BADGES[type].labelKey)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('menus.description')}>
              <Textarea
                value={form.description}
                onChange={(event) => setField('description', event.target.value)}
                rows={2}
                className="resize-none"
              />
            </Field>
            <ToggleSwitch
              checked={form.isPublic}
              onChange={(isPublic) => setField('isPublic', isPublic)}
              label={t('menus.isPublic')}
            />
          </fieldset>
          <FormError mutation={create} />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={menuForm.requestClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={create.isSubmitting}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Modal>
    </PageContainer>
  );
}
