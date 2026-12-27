import { afterEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import App from '../App';
import AdminLayout from '../components/layout/AdminLayout';
import CocktailFormPage from '../pages/admin/CocktailFormPage';
import MenuEditPage from '../pages/admin/MenuEditPage';
import SettingsPage from '../pages/admin/SettingsPage';
import { AppProviders } from '../test/appProviders';
import { act, fireEvent, screen, waitFor, within } from '../test/test-utils';
import { clearToasts, renderWithFeedback } from '../test/feedback';
import {
  buildAdminSiteSettings,
  buildCocktailDetail,
  buildMenu,
  buildMenuCocktail,
} from '../test/factories';
import { captureRequest, holdApiResponse, mockApiError, mockApiResponse } from '../test/msw/utils';
import { getFileInput } from '../test/fileInput';
import { announceUpdate } from '../pwa/updateAvailable';
import { registerChunkReloadHandler } from '../utils/chunkReload';
import i18n from '../i18n';

const recipe = buildCocktailDetail({ id: 42, name: 'Spritz' });
const site = buildAdminSiteSettings({ siteName: 'Bar' });
const button = (name: string) => screen.getByRole('button', { name });
const link = (name: string) => screen.getByRole('link', { name });
const change = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });
const warned = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

function openPage(path: string) {
  localStorage.setItem('token', 'admin-token');
  window.history.pushState({ idx: 1 }, '', '/admin/' + path);
  mockApiResponse('get', '/api/settings', site);
  mockApiResponse('get', '/api/cocktails/42', recipe);
  renderWithFeedback(
    <AppProviders>
      <Routes>
        <Route path="/admin" element={<AdminLayout />}>
          <Route path="settings" element={<SettingsPage />} />
          <Route path="cocktails/new" element={<CocktailFormPage />} />
          <Route path="cocktails/:id" element={<CocktailFormPage />} />
          <Route path="cocktails" element={<p>Recipe list</p>} />
          <Route path="menus/:id" element={<MenuEditPage />} />
          <Route path="units" element={<p>Unit list</p>} />
        </Route>
        <Route path="/login" element={<p>Signed out</p>} />
      </Routes>
    </AppProviders>,
  );
  return userEvent.setup();
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearToasts();
});

describe('Admin navigation', () => {
  it('keeps the first destination through repeated attempts and focuses Stay', async () => {
    const user = openPage('cocktails/new');
    const name = await screen.findByRole('textbox', { name: /Name/ });
    expect(warned()).toBe(false);
    await user.type(name, 'Rum');
    expect(warned()).toBe(true);
    await user.click(button('Navigation menu'));
    await user.click(link('Units'));
    expect(button('Stay')).toHaveFocus();
    await user.click(button('Stay'));
    expect(name).toHaveValue('Rum');
    expect(warned()).toBe(true);
    const push = vi.spyOn(window.history, 'pushState');
    fireEvent.click(link('Units'));
    fireEvent.click(link('Settings'));
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    await user.click(button('Leave'));
    expect(await screen.findByText('Unit list')).toBeVisible();
    expect(push).toHaveBeenCalledOnce();
    expect(warned()).toBe(false);
  });

  it('restores a blocked Back entry, then replays it exactly once even after another attempt', async () => {
    window.history.pushState({ idx: 0 }, '', '/admin/units');
    const user = openPage('cocktails/42');
    const name = await screen.findByDisplayValue('Spritz');
    change(name, 'Rum');
    const go = vi.spyOn(window.history, 'go');
    window.history.back();
    await screen.findByRole('alertdialog');
    await waitFor(() => expect(window.history.state.idx).toBe(1));
    expect(name).toHaveValue('Rum');
    fireEvent.click(link('Settings'));
    await user.click(button('Leave'));
    expect(await screen.findByText('Unit list')).toBeVisible();
    expect(go.mock.calls).toEqual([[1], [-1]]);
    window.history.forward();
    expect(await screen.findByDisplayValue('Spritz')).toBeVisible();
    expect(warned()).toBe(false);
  });

  it('asks in French before voluntary logout, without ending a cancelled session', async () => {
    await i18n.changeLanguage('fr');
    const user = openPage('settings');
    change(await screen.findByDisplayValue('Bar'), 'Salon');
    await user.click(button('Déconnexion'));
    expect(
      screen.getByRole('alertdialog', { name: 'Quitter cette page ?' }),
    ).toHaveAccessibleDescription('Les modifications non enregistrées seront perdues.');
    await user.click(button('Rester'));
    expect(localStorage.getItem('token')).toBe('admin-token');
    await user.click(button('Déconnexion'));
    await user.click(button('Quitter'));
    expect(await screen.findByText('Signed out')).toBeVisible();
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('lets a 401 end the session while a question is open', async () => {
    localStorage.setItem('token', 'admin-token');
    window.history.pushState({ idx: 1 }, '', '/admin/settings');
    mockApiResponse('get', '/api/settings', site);
    const release = holdApiResponse('put', '/api/settings', { error: 'Expired' }, 401);
    renderWithFeedback(
      <AppProviders>
        <App />
      </AppProviders>,
    );
    const name = await screen.findByDisplayValue('Bar');
    change(name, 'Other');
    await userEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]!);
    await userEvent.click(link('Units'));
    expect(screen.getByRole('alertdialog')).toBeVisible();
    release();
    expect(await screen.findByRole('button', { name: 'Sign In' })).toBeVisible();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(warned()).toBe(false);
  });

  it('prevents automatic chunk reloads and confirms a proposed reload once', async () => {
    const reload = vi.fn(() => expect(warned()).toBe(false));
    const user = openPage('settings');
    change(await screen.findByDisplayValue('Bar'), 'New');
    vi.stubGlobal('location', { ...window.location, reload });
    registerChunkReloadHandler();
    window.dispatchEvent(new Event('vite:preloadError'));
    act(() => announceUpdate());
    expect(reload).not.toHaveBeenCalled();
    await user.click(button('Reload'));
    await user.click(button('Stay'));
    expect(reload).not.toHaveBeenCalled();
    expect(warned()).toBe(true);
    await user.click(button('Reload'));
    await user.click(button('Leave'));
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('Independent baselines', () => {
  it('keeps newer site edits while saving, including an independently dirty embed form', async () => {
    const user = openPage('settings');
    const name = await screen.findByDisplayValue('Bar');
    const origins = screen.getByLabelText('Allowed sites');
    const [saveSite, saveOrigins] = screen.getAllByRole('button', { name: 'Save' });
    expect(warned()).toBe(false);
    change(name, 'One');
    const release = holdApiResponse('put', '/api/settings', { ...site, siteName: 'One' });
    await user.click(saveSite!);
    change(name, 'Two');
    change(origins, 'https://example.org');
    release();
    await screen.findByText('Site settings updated');
    expect(name).toHaveValue('Two');
    change(origins, '');
    expect(warned()).toBe(true);
    change(name, 'One');
    expect(warned()).toBe(false);
    const saved = 'https://example.org';
    change(origins, saved + '/');
    mockApiResponse('put', '/api/settings', { ...site, embedOrigins: [saved] });
    await user.click(saveOrigins!);
    await screen.findByText('Allowed sites updated');
    expect(origins).toHaveValue(saved);
    expect(warned()).toBe(false);
    change(origins, '');
    mockApiError('put', '/api/settings', 400, 'Rejected');
    await user.click(saveOrigins!);
    await screen.findByText('Rejected');
    expect(warned()).toBe(true);
    change(origins, saved);
    expect(warned()).toBe(false);
  });

  it('retains the newer profile, never writing passwords to storage or history', async () => {
    const user = openPage('settings');
    await screen.findByDisplayValue('Bar');
    const email = await screen.findByDisplayValue('admin@carta.local');
    const password = screen.getByLabelText(/Current Password/);
    change(email, 'updated@example.org');
    change(password, 'secret-current');
    const release = holdApiResponse('put', '/api/settings/profile', {
      id: 1,
      email: 'updated@example.org',
    });
    await user.click(screen.getAllByRole('button', { name: 'Save' })[2]!);
    change(email, 'later@example.org');
    change(password, 'secret-later');
    release();
    await screen.findByText('Profile updated');
    expect(email).toHaveValue('later@example.org');
    expect(password).toHaveValue('secret-later');
    change(email, 'updated@example.org');
    expect(warned()).toBe(true);
    await user.click(link('Units'));
    await user.click(button('Stay'));
    expect(password).toHaveValue('secret-later');
    expect(JSON.stringify(vi.mocked(localStorage.setItem).mock.calls)).not.toContain('secret-');
    expect(JSON.stringify(history.state)).not.toContain('secret-');
    change(password, '');
    expect(warned()).toBe(false);
  });

  it('does not apply a password change after the session is replaced', async () => {
    const user = openPage('settings');
    await screen.findByDisplayValue('Bar');
    const password = screen.getByLabelText(/Current Password/);
    change(password, 'secret-current');
    const release = holdApiResponse('put', '/api/settings/profile', {
      id: 1,
      email: 'admin@carta.local',
      token: 'old-response',
    });
    const save = screen.getAllByRole('button', { name: 'Save' })[2]!;
    await user.click(save);
    expect(save).toBeDisabled();
    localStorage.setItem('token', 'replacement-session');
    release();
    await waitFor(() => expect(save).toBeEnabled());
    expect(localStorage.getItem('token')).toBe('replacement-session');
    expect(password).toHaveValue('secret-current');
  });

  it('does not block a revoked session even when the profile is dirty', async () => {
    const assign = vi.fn(() => expect(warned()).toBe(false));
    mockApiResponse('post', '/api/auth/logout-all', { message: 'ok' });
    const user = openPage('settings');
    change(await screen.findByDisplayValue('Bar'), 'Draft');
    vi.stubGlobal('location', { ...window.location, assign });
    await user.click(button('Sign out everywhere'));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Sign out everywhere' }),
    );
    await waitFor(() => expect(assign).toHaveBeenCalledOnce());
    expect(warned()).toBe(false);
  });

  it('ignores composition saves and compares later edits to the confirmed menu information', async () => {
    const menu = buildMenu({
      id: 1,
      cocktails: [buildMenuCocktail({ cocktail: { name: 'Spritz' } })],
    });
    mockApiResponse('get', '/api/menus/1', menu);
    mockApiResponse('put', '/api/menus/1', menu);
    const user = openPage('menus/1');
    const field = await screen.findByRole('textbox', { name: 'Description' });
    await user.click(button('Remove Spritz from the menu'));
    expect(warned()).toBe(false);
    change(field, 'One');
    const release = holdApiResponse('put', '/api/menus/1', { ...menu, description: 'One' });
    await user.click(button('Save'));
    change(field, 'Two');
    release();
    await screen.findByText('Menu updated');
    expect(field).toHaveValue('Two');
    expect(warned()).toBe(true);
    change(field, 'One');
    expect(warned()).toBe(false);
  });
});

describe('Recipe changes', () => {
  it.each(['new', '42'])(
    'protects %s edits through failure and leaves cleanly after success',
    async (id) => {
      const user = openPage('cocktails/' + id);
      const name = await screen.findByRole('textbox', { name: /Name/ });
      expect(warned()).toBe(false);
      change(name, 'Other');
      change(name, id === 'new' ? '' : 'Spritz');
      expect(warned()).toBe(false);
      change(name, 'New');
      const method = id === 'new' ? 'post' : 'put';
      const path = '/api/cocktails' + (id === 'new' ? '' : '/42');
      mockApiError(method, path, 400, 'Rejected');
      await user.click(button('Save'));
      await screen.findByText('Rejected');
      await user.click(button('Cancel'));
      await user.click(button('Stay'));
      expect(name).toHaveValue('New');
      mockApiResponse(method, path, { ...recipe, name: 'New' });
      await user.click(button('Save'));
      expect(await screen.findByText('Recipe list')).toBeVisible();
      expect(warned()).toBe(false);
    },
  );

  it('never sends the admin back to the recipe list after leaving during a save', async () => {
    const user = openPage('cocktails/new');
    change(await screen.findByRole('textbox', { name: /Name/ }), 'Spritz');
    const release = holdApiResponse('post', '/api/cocktails', recipe);
    await user.click(button('Save'));
    await user.click(link('Units'));
    await user.click(button('Leave'));
    await screen.findByText('Unit list');
    release();
    await screen.findByText('Cocktail created');
    expect(screen.getByText('Unit list')).toBeVisible();
    expect(warned()).toBe(false);
  });

  it('keeps later changes on the created recipe and never duplicates the POST', async () => {
    const user = openPage('cocktails/new');
    const name = await screen.findByRole('textbox', { name: /Name/ });
    change(name, 'Spritz');
    const release = holdApiResponse('post', '/api/cocktails', recipe);
    const created = captureRequest('post', '/api/cocktails');
    await user.click(button('Save'));
    await created.body;
    change(name, 'Newer');
    release();
    await screen.findByText('Edit Cocktail');
    expect(name).toHaveValue('Newer');
    expect(warned()).toBe(true);
    change(name, 'Spritz');
    expect(warned()).toBe(false);
    mockApiResponse('put', '/api/cocktails/42', recipe);
    await user.click(button('Save'));
    await screen.findByText('Recipe list');
    expect(created.count()).toBe(1);
  });

  it('leaves a later edit on the existing recipe and compares it to the response', async () => {
    const user = openPage('cocktails/42');
    const name = await screen.findByDisplayValue('Spritz');
    change(name, 'Rum');
    const release = holdApiResponse('put', '/api/cocktails/42', { ...recipe, name: 'Rum' });
    const update = captureRequest('put', '/api/cocktails/42');
    await user.click(button('Save'));
    await update.body;
    change(name, 'Spritz');
    release();
    await screen.findByText('Cocktail updated');
    await waitFor(() => expect(warned()).toBe(true));
    expect(name).toHaveValue('Spritz');
    change(name, 'Rum');
    expect(warned()).toBe(false);
  });

  it('keeps an ingredient typed during an earlier creation', async () => {
    const user = openPage('cocktails/new');
    await screen.findByRole('textbox', { name: 'Name' });
    await user.click(button('New ingredient…'));
    const field = screen.getAllByRole('textbox', { name: 'Name' })[1]!;
    change(field, 'Ginger');
    const release = holdApiResponse('post', '/api/ingredients', { id: 4, name: 'Ginger' });
    await user.click(button('Create'));
    change(field, 'Lemon');
    release();
    await screen.findByText('Ingredient created');
    expect(field).toHaveValue('Lemon');
    expect(warned()).toBe(true);
  });

  it('keeps an independent ingredient draft after saving a recipe', async () => {
    const user = openPage('cocktails/42');
    await screen.findByDisplayValue('Spritz');
    await user.click(button('New ingredient…'));
    const field = screen.getAllByRole('textbox', { name: 'Name' })[1]!;
    change(field, 'Ginger');
    mockApiResponse('put', '/api/cocktails/42', recipe);
    await user.click(button('Save'));
    await screen.findByText('Cocktail updated');
    expect(field).toHaveValue('Ginger');
    expect(warned()).toBe(true);
    change(field, '');
    expect(warned()).toBe(false);
  });

  it('keeps a failed photo upload protected when creation switches to editing', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    mockApiResponse('post', '/api/cocktails', recipe);
    mockApiError('post', '/api/cocktails/42/image', 400, 'Image refused');
    const user = openPage('cocktails/new');
    change(await screen.findByRole('textbox', { name: /Name/ }), 'Spritz');
    await user.upload(getFileInput(), new File(['img'], 'drink.png', { type: 'image/png' }));
    await user.click(button('Save'));
    await screen.findByText('Edit Cocktail');
    await user.click(link('Units'));
    await user.click(button('Stay'));
    expect(screen.getByText('drink.png')).toBeVisible();
    expect(warned()).toBe(true);
  });
});
