import { lazy, Suspense, type ReactNode } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import type { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import AdminLayout from '../components/layout/AdminLayout';
import CocktailFormPage from '../pages/admin/CocktailFormPage';
import MenuEditPage from '../pages/admin/MenuEditPage';
import SettingsPage from '../pages/admin/SettingsPage';
import { AppProviders } from './appProviders';
import { act, fireEvent, screen } from './test-utils';
import { renderWithFeedback } from './feedback';
import { buildAdminSiteSettings, buildCocktailDetail } from './factories';
import { mockApiResponse } from './msw/utils';

export const recipe = buildCocktailDetail({ id: 42, name: 'Spritz' });
export const site = buildAdminSiteSettings({ siteName: 'Bar', siteIcon: '' });
export const button = (name: string) => screen.getByRole('button', { name });
export const link = (name: string) => screen.getByRole('link', { name });
export const change = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });
export const warned = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

export function openWithDelayedPage(
  path: string,
  target: 'units' | 'list' = 'units',
  dashboard?: ReactNode,
) {
  let release!: () => void;
  const loading = new Promise<void>((resolve) => {
    release = resolve;
  });
  const Destination = lazy(async () => {
    await loading;
    return {
      default: () =>
        target === 'units' ? (
          <p>Unit list</p>
        ) : (
          <Link to="/admin/cocktails/new">Create another</Link>
        ),
    };
  });
  return {
    user: openPage(path, { dashboard, [target]: <Destination /> }),
    finish: () =>
      act(async () => {
        release();
        await loading;
      }),
  };
}

/** Exercise the real authenticated layout with control over which routes are ready. */
export function openPage(
  path: string,
  {
    drink = recipe,
    units = <p>Unit list</p>,
    list = <p>Recipe list</p>,
    dashboard,
    queryClient,
    idx = 1,
  }: {
    drink?: typeof recipe;
    units?: ReactNode;
    list?: ReactNode;
    dashboard?: ReactNode;
    queryClient?: QueryClient;
    idx?: number;
  } = {},
) {
  localStorage.setItem('token', 'admin-token');
  window.history.pushState({ idx }, '', path ? '/admin/' + path : '/admin');
  mockApiResponse('get', '/api/settings', site);
  mockApiResponse('get', '/api/cocktails/42', drink);
  renderWithFeedback(
    <AppProviders>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={dashboard} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="cocktails/new" element={<CocktailFormPage />} />
            <Route path="cocktails/:id" element={<CocktailFormPage />} />
            <Route path="cocktails" element={list} />
            <Route path="menus/:id" element={<MenuEditPage />} />
            <Route path="units" element={units} />
          </Route>
          <Route path="/login" element={<p>Signed out</p>} />
        </Routes>
      </Suspense>
    </AppProviders>,
    { queryClient },
  );
  return userEvent.setup();
}
