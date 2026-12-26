import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { menus as menusApi } from '../../../services/api';
import type { MenuDetail } from '../../../types';
import { useMenu } from '../../../queries/menus';
import PageContainer from '../PageContainer';
import Alert from '../../ui/Alert';
import Button from '../../ui/Button';
import Spinner from '../../ui/Spinner';
import { cx, focusRingClasses } from '../../ui/classNames';
import { isSystemMenu } from './isSystemMenu';
import MenuConflictAlert from './MenuConflictAlert';
import MenuInfoForm, { type MenuInfoValues } from './MenuInfoForm';
import MenuSectionsManager from './MenuSectionsManager';
import { sectionContents } from './sectionContents';
import { updateMenu, useMenuMutation } from './useMenuMutation';
import PageTitle from '../PageTitle';

interface MenuEditorLayoutProps {
  menuId: number;
  /** What the menu holds, for the texts of the sections. */
  itemLabel: 'cocktails' | 'bottles';
  title: (menu: MenuDetail) => string;
  /** What the admin should know first, under the title. */
  header?: (menu: MenuDetail) => ReactNode;
  /** The composition of the menu. */
  children: (menu: MenuDetail) => ReactNode;
}

function BackToList() {
  const { t } = useTranslation();
  return (
    <Link
      to="/admin/menus"
      className={cx('text-sm text-fg-muted hover:text-fg rounded-control', focusRingClasses)}
    >
      ← {t('menus.backToList')}
    </Link>
  );
}

/** Both pages key the entire editor by menu ID so a cached menu cannot inherit an open dialog. */
export default function MenuEditorLayout({
  menuId,
  itemLabel,
  title,
  header,
  children,
}: MenuEditorLayoutProps) {
  const { t } = useTranslation();
  const menuQuery = useMenu(menuId);
  const titleRef = useRef<HTMLDivElement>(null);
  // Queued with the composition changes of the menu, so its refetch never hides one of them.
  const saveInfo = useMenuMutation<Partial<MenuInfoValues>>({
    menuId,
    mutationFn: (values) => menusApi.update(menuId, values),
    applyConfirmed: (state, values) => updateMenu(state, (menu) => ({ ...menu, ...values })),
    successMessage: 'menus.updated',
  });

  // The button is only disabled once React re-renders: a fast double click would queue the same save twice.
  const isSavingInfo = useRef(false);
  const submitInfo = (values: Partial<MenuInfoValues>) => {
    if (isSavingInfo.current) return;
    isSavingInfo.current = true;
    saveInfo.mutate(values, {
      onSettled: () => {
        isSavingInfo.current = false;
      },
    });
  };

  if (menuQuery.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }

  const menu = menuQuery.data;
  const retry = (
    <Button
      variant="secondary"
      size="sm"
      loading={menuQuery.isFetching}
      onClick={() => menuQuery.refetch({ cancelRefetch: false })}
    >
      {t('common.retry')}
    </Button>
  );
  if (!menu) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-12 text-center">
        <p className="text-danger">{t(menu === null ? 'menus.notFound' : 'menus.loadError')}</p>
        {menu === undefined && retry}
        <BackToList />
      </div>
    );
  }

  return (
    <PageContainer width="form">
      {/* Focusable by script only: takes the focus once a conflict is answered */}
      <div ref={titleRef} tabIndex={-1} className="mb-6">
        <PageTitle>{title(menu)}</PageTitle>
      </div>
      {menuQuery.isRefetchError && (
        <Alert tone="danger" className="mb-6">
          <p>{t('menus.refreshError')}</p>
          {retry}
        </Alert>
      )}
      {header?.(menu)}
      <MenuInfoForm
        menu={menu}
        lockedFields={isSystemMenu(menu) ? ['slug'] : []}
        onSave={submitInfo}
        isSaving={saveInfo.isPending}
      />
      <MenuSectionsManager
        menuId={menu.id}
        sections={menu.sections}
        contents={sectionContents(menu)}
        itemLabel={itemLabel}
      />
      {children(menu)}
      <div className="mt-6">
        <BackToList />
      </div>
      <MenuConflictAlert menu={menu} onAnswered={() => titleRef.current?.focus()} />
    </PageContainer>
  );
}
