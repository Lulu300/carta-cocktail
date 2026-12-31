import { lazy, Suspense, type ReactNode } from 'react';
import { expect } from 'vitest';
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
import { getFileInput } from './fileInput';

export const recipe = buildCocktailDetail({ id: 42, name: 'Spritz' });
export const site = buildAdminSiteSettings({ siteName: 'Bar', siteIcon: '' });
export const button = (name: string) => screen.getByRole('button', { name });
export const link = (name: string) => screen.getByRole('link', { name });
export const change = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });
export const warned = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

/**
 * Goes on with the draft after the recipe changed elsewhere, with the same choice for every field
 * changed on both sides (C-102). Without a choice, the test fails if there is one to make.
 */
export async function resumeDraft(
  user: ReturnType<typeof openPage>,
  choice?: 'Keep mine' | 'Take the saved one',
) {
  const resume = await screen.findByRole('button', { name: 'Resume with my changes' });
  if (choice)
    for (const radio of screen.getAllByRole('radio', { name: choice })) await user.click(radio);
  expect(resume).toBeEnabled();
  await user.click(resume);
}

export function escapeDialog() {
  return fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
}

export async function uploadImport(user: ReturnType<typeof openPage>, file: File) {
  await user.click(button('Import'));
  expect(warned()).toBe(false);
  await user.upload(getFileInput(), file);
  await screen.findByText(file.name);
  return user;
}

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
    bottles,
    queryClient,
    idx = 1,
  }: {
    drink?: typeof recipe;
    units?: ReactNode;
    list?: ReactNode;
    dashboard?: ReactNode;
    bottles?: ReactNode;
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
            <Route path="bottles" element={bottles} />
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
