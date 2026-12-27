import { afterEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { button, change, link, openPage, recipe, site, warned } from '../test/unsavedChanges';
import { AppProviders } from '../test/appProviders';
import { act, fireEvent, screen, waitFor, within } from '../test/test-utils';
import { clearToasts, renderWithFeedback } from '../test/feedback';
import {
  buildBottle,
  buildCocktailIngredient,
  buildCategory,
  buildUnit,
  buildMenu,
  buildMenuCocktail,
} from '../test/factories';
import { captureRequest, holdApiResponse, mockApiError, mockApiResponse } from '../test/msw/utils';
import { getFileInput } from '../test/fileInput';
import { announceUpdate } from '../pwa/updateAvailable';
import { registerChunkReloadHandler } from '../utils/chunkReload';
import i18n from '../i18n';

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

  const rotation = { id: 1, email: 'admin@carta.local', token: 'rotated' };
  const path = '/api/settings/profile';
  const credentials = { currentPassword: 'fixture-current', newPassword: 'fixture-new-example' };

  async function prepareRotation() {
    const user = openPage('settings');
    const name = await screen.findByDisplayValue('Bar');
    await screen.findByDisplayValue(rotation.email);
    change(screen.getByLabelText('Current Password'), credentials.currentPassword);
    change(screen.getByLabelText('New Password'), credentials.newPassword);
    change(screen.getByLabelText('Confirm Password'), credentials.newPassword);
    const release = holdApiResponse('put', path, rotation);
    const request = captureRequest('put', path);
    const save = screen.getAllByRole('button', { name: 'Save' })[2]!;
    const submit = async () => {
      await user.click(save);
      expect(await request.body).toEqual(credentials);
      expect(save).toBeDisabled();
    };
    return { user, name, submit, release, save, request };
  }

  it.each([
    ['before', 'Leave'],
    ['after', 'Leave'],
    ['before', 'Stay'],
    ['after', 'Stay'],
  ])('handles password rotation %s answering %s to logout', async (order, choice) => {
    const { user, name, submit, release } = await prepareRotation();
    change(name, 'Draft');
    await submit();
    await user.click(button('Logout'));
    if (order === 'before') {
      release();
      await screen.findByText('Profile updated');
    }
    await user.click(button(choice));
    if (order === 'after') {
      release();
      if (choice === 'Stay') await screen.findByText('Profile updated');
    }
    if (choice === 'Stay') {
      expect(name).toHaveValue('Draft');
      expect(warned()).toBe(true);
      expect(localStorage.getItem('token') === rotation.token).toBe(true);
      await user.click(button('Logout'));
      await user.click(button('Leave'));
    }
    await screen.findByText('Signed out');
    expect(localStorage.getItem('token') === null).toBe(true);
    expect(warned()).toBe(false);
  });

  it('refuses to submit credentials from an obsolete session', async () => {
    const { user, request, save, release } = await prepareRotation();
    localStorage.setItem('token', 'replacement-session');
    await user.click(save);
    release();
    await waitFor(() => expect(save).toBeEnabled());
    expect(request.count()).toBe(0);
    expect(await screen.findByText(/Your session has changed/)).toBeVisible();
    expect(warned()).toBe(true);
  });

  it.each(['replace', 'remove'])('ignores a late profile response after %s', async (action) => {
    const { submit, save, release } = await prepareRotation();
    await submit();
    if (action === 'replace') localStorage.setItem('token', 'replacement-session');
    else localStorage.removeItem('token');
    release();
    await waitFor(() => expect(save).toBeEnabled());
    expect(
      localStorage.getItem('token') === (action === 'replace' ? 'replacement-session' : null),
    ).toBe(true);
    expect(screen.queryByText('Profile updated')).not.toBeInTheDocument();
    expect(warned()).toBe(true);
  });

  it('continues to the first requested destination if the last pending draft is saved', async () => {
    const { user, submit, release } = await prepareRotation();
    await submit();
    await user.click(link('Units'));
    expect(button('Stay')).toBeVisible();
    release();
    expect(await screen.findByText('Unit list')).toBeVisible();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('keeps new edits protected during a restore report and allows the forced sign-in', async () => {
    const assign = vi.fn(() => expect(warned()).toBe(false));
    mockApiResponse('post', '/api/backup/import', { skippedFiles: 1, restartRecommended: false });
    const user = openPage('settings');
    const name = await screen.findByDisplayValue('Bar');
    vi.stubGlobal('location', { ...window.location, assign });
    await restore(user);
    await screen.findByRole('button', { name: 'Sign in again' });
    change(name, 'Later');
    expect(warned()).toBe(true);
    await user.click(link('Units'));
    await user.click(button('Stay'));
    expect(name).toHaveValue('Later');
    await user.click(button('Sign in again'));
    expect(assign).toHaveBeenCalledWith('/login?reason=backup-restored');
  });

  async function restore(user: ReturnType<typeof userEvent.setup>) {
    await user.upload(
      getFileInput(),
      new File(['mock'], 'sample.zip', { type: 'application/zip' }),
    );
    await user.click(button('Restore Backup'));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Restore Backup' }),
    );
  }

  it.each([200, 400])(
    'only exempts the immediate forced departure on restore status %s',
    async (status) => {
      const assign = vi.fn(() => expect(warned()).toBe(false));
      if (status === 200)
        mockApiResponse('post', '/api/backup/import', {
          skippedFiles: 0,
          restartRecommended: false,
        });
      else mockApiError('post', '/api/backup/import', status, 'Refused');
      const user = openPage('settings');
      change(await screen.findByDisplayValue('Bar'), 'Draft');
      vi.stubGlobal('location', { ...window.location, assign });
      await restore(user);
      if (status === 200) await waitFor(() => expect(assign).toHaveBeenCalledOnce());
      else {
        await screen.findByText('Refused');
        expect(assign).not.toHaveBeenCalled();
        expect(warned()).toBe(true);
      }
    },
  );

  it('keeps the draft on a rejected menu', async () => {
    mockApiResponse('get', '/api/menus/1', buildMenu({ id: 1 }));
    mockApiError('put', '/api/menus/1', 400, 'Rejected');
    const user = openPage('menus/1');
    const description = await screen.findByRole('textbox', { name: 'Description' });
    change(description, 'Draft');
    await user.click(button('Save'));
    await screen.findByText('Rejected');
    await user.click(link('Settings'));
    await user.click(button('Stay'));
    expect(description).toHaveValue('Draft');
    expect(warned()).toBe(true);
  });

  it('keeps the form on the current settings link without asking', async () => {
    const user = openPage('settings');
    const name = await screen.findByDisplayValue('Bar');
    change(name, 'Draft');
    await user.click(link('Settings'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(name).toHaveValue('Draft');
    expect(warned()).toBe(true);
  });
  it('does not block a revoked session even when the site name is dirty', async () => {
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

  it('compares preferred bottles as a set, including changes while saving', async () => {
    const bottles = [1, 2].map((id) =>
      buildBottle({ id, categoryId: 1, remainingPercent: 100, name: 'Rum ' + id }),
    );
    const preferredBottles = bottles.map((bottle) => ({
      id: bottle.id,
      cocktailIngredientId: 7,
      bottleId: bottle.id,
      bottle,
    }));
    const line = buildCocktailIngredient({
      id: 7,
      cocktailId: 42,
      sourceType: 'CATEGORY',
      categoryId: 1,
      unitId: 1,
      quantity: 5,
      preferredBottles,
    });
    const drink = { ...recipe, ingredients: [line] };
    mockApiResponse('get', '/api/categories', [buildCategory({ id: 1 })]);
    mockApiResponse('get', '/api/bottles', bottles);
    mockApiResponse('get', '/api/units', [buildUnit({ id: 1 })]);
    const user = openPage('cocktails/42', { drink });
    const first = await screen.findByRole('checkbox', { name: 'Rum 1' });
    expect(warned()).toBe(false);
    await user.click(first);
    expect(warned()).toBe(true);
    await user.click(first);
    expect(warned()).toBe(false);
    const release = holdApiResponse('put', '/api/cocktails/42', { ...drink, name: 'Confirmed' });
    const request = captureRequest('put', '/api/cocktails/42');
    await user.click(button('Save'));
    expect(await request.body).toMatchObject({ ingredients: [{ preferredBottleIds: [2, 1] }] });
    // Restore the same set in a different order than the submitted [2, 1].
    const second = screen.getByRole('checkbox', { name: 'Rum 2' });
    await user.click(second);
    await user.click(second);
    release();
    expect(await screen.findByText('Recipe list')).toBeVisible();
    expect(warned()).toBe(false);
  });

  it('keeps a second image selected during the first upload', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    mockApiResponse('put', '/api/cocktails/42', recipe);
    const release = holdApiResponse('post', '/api/cocktails/42/image', {
      ...recipe,
      imagePath: 'first.png',
    });
    const upload = captureRequest('post', '/api/cocktails/42/image');
    const user = openPage('cocktails/42');
    await screen.findByDisplayValue('Spritz');
    const pick = (name: string) =>
      user.upload(getFileInput(), new File(['img'], name, { type: 'image/png' }));
    await pick('first.png');
    await user.click(button('Save'));
    await upload.body;
    await pick('later.png');
    release();
    await waitFor(() => expect(button('Save')).toBeEnabled());
    expect(screen.getByText('later.png')).toBeVisible();
    expect(warned()).toBe(true);
  });
  it('keeps a failed photo upload protected when creation switches to editing', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    mockApiResponse('post', '/api/cocktails', recipe);
    mockApiError('post', '/api/cocktails/42/image', 400, 'Image refused');
    const created = captureRequest('post', '/api/cocktails');
    const user = openPage('cocktails/new');
    change(await screen.findByRole('textbox', { name: /Name/ }), 'Spritz');
    await user.upload(getFileInput(), new File(['img'], 'drink.png', { type: 'image/png' }));
    await user.click(button('Save'));
    await screen.findByText('Edit Cocktail');
    await user.click(link('Units'));
    await user.click(button('Stay'));
    expect(screen.getByText('drink.png')).toBeVisible();
    expect(warned()).toBe(true);
    mockApiResponse('put', '/api/cocktails/42', recipe);
    mockApiResponse('post', '/api/cocktails/42/image', { ...recipe, imagePath: 'drink.png' });
    const retry = captureRequest('post', '/api/cocktails/42/image');
    const updated = captureRequest('put', '/api/cocktails/42');
    await user.click(button('Save'));
    await screen.findByText('Recipe list');
    expect(created.count()).toBe(1);
    expect(updated.count()).toBe(1);
    expect(retry.count()).toBe(1);
    expect(warned()).toBe(false);
  });
});
