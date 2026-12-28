import { afterEach, it, expect, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { act, createTestQueryClient, fireEvent, screen, waitFor, within } from '../test/test-utils';
import {
  button,
  escapeDialog as escape,
  link,
  openPage,
  openWithDelayedPage,
  warned,
  change,
} from '../test/unsavedChanges';
import { clearToasts } from '../test/feedback';
import { server } from '../test/msw/server';
import {
  captureRequest,
  mockApiError,
  mockApiResponse,
  holdApiResponse,
  readJsonObject,
  errorResponse,
} from '../test/msw/utils';
import { qk } from '../queries/keys';
import type { MenuDetail, MenuSection } from '../types';
import {
  buildCategoryTypeListItem,
  buildBottle,
  buildMenu,
  buildMenuSection,
  buildApiToken,
} from '../test/factories';
import BottlesPage from '../pages/admin/BottlesPage';
import CategoriesPage from '../pages/admin/CategoriesPage';
import IngredientsPage from '../pages/admin/IngredientsPage';
import UnitsPage from '../pages/admin/UnitsPage';
import MenusPage from '../pages/admin/MenusPage';
import i18n from '../i18n';

afterEach(clearToasts);
const modal = () => screen.getByRole('dialog');
const field = (name: string) => within(modal()).getByRole('textbox', { name });
const action = (name: string) => within(modal()).getByRole('button', { name });

it.each([
  ['en', 'Add Unit', 'Plural', 'Stay', 'Discard', 'Cancel'],
  ['fr', 'Ajouter une unité', 'Pluriel', 'Rester', 'Abandonner', 'Annuler'],
] as const)(
  'keeps the active unit on declined local exits in %s',
  async (lang, add, plural, stay, discard, cancel) => {
    await i18n.changeLanguage(lang);
    const user = openPage('units', { units: <UnitsPage /> });
    await user.click(button(add));
    const input = field(plural);
    change(input, 'cups');
    escape();
    expect(button(stay)).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(input).toHaveValue('cups');
    const dialog = modal();
    fireEvent.pointerDown(dialog, { clientX: -10, clientY: -10 });
    fireEvent.click(dialog, { clientX: -10, clientY: -10 });
    await user.click(button(stay));
    await user.click(action(cancel));
    await user.click(button(discard));
    expect(warned()).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);

it('compares nested translations by value in edit mode', async () => {
  const user = openPage('units', { units: <UnitsPage /> });
  await user.click((await screen.findAllByRole('button', { name: 'Edit' }))[0]!);
  const toggle = action('Translations of the abbreviation');
  await user.click(toggle);
  expect(warned()).toBe(false);
  const translated = field('Français') as HTMLInputElement;
  const original = translated.value;
  change(translated, 'cuill.');
  await user.click(toggle);
  escape();
  await user.click(button('Stay'));
  await user.click(toggle);
  change(field('Français'), original);
  expect(warned()).toBe(false);
  escape();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

// jsdom does not expose a partially typed exponent. Real browsers expose
// an empty value and badInput even when the last keystroke changed the text.
function partialNumber(input: HTMLElement, badInput: boolean) {
  Object.defineProperty(input, 'validity', { configurable: true, value: { badInput } });
  fireEvent.input(input);
}

it('guards multiple incomplete bottle numbers and a partial date independently', async () => {
  openPage('?newInCategory=2', { dashboard: <BottlesPage /> });
  await screen.findByRole('dialog');
  const price = within(modal()).getByRole('spinbutton', { name: 'Purchase price (€)' });
  const alcohol = within(modal()).getByRole('spinbutton', { name: 'Alcohol (% vol.)' });
  partialNumber(price, true);
  expect(warned()).toBe(true);
  partialNumber(alcohol, true);
  partialNumber(price, false);
  expect(warned()).toBe(true);
  change(field('Opened On'), '12/');
  partialNumber(alcohol, false);
  expect(warned()).toBe(true);
  change(field('Opened On'), '');
  expect(warned()).toBe(false);
});

it.each(['save', 'discard'])(
  'returns to Add Bottle after a linked creation ends with %s',
  async (mode) => {
    const user = openPage('bottles?newInCategory=2', { bottles: <BottlesPage /> });
    const release = holdApiResponse('post', '/api/bottles', buildBottle(), 201);
    const request = captureRequest('post', '/api/bottles');
    await screen.findByRole('dialog');
    change(field('Name (brand)'), 'Reserve');
    if (mode === 'save') {
      await user.click(action('Save'));
      await request.body;
    }
    escape();
    expect(button('Stay')).toHaveFocus();
    if (mode === 'save') release();
    else await user.click(button('Discard'));
    await waitFor(() => expect(button('Add Bottle')).toHaveFocus());
    expect(request.count()).toBe(Number(mode === 'save'));
    expect(location.search).toBe('');
  },
);

it('discards an incomplete conversion factor only after consent', async () => {
  const user = openPage('units', { units: <UnitsPage /> });
  await user.click(button('Add Unit'));
  const factor = within(modal()).getByRole('spinbutton');
  partialNumber(factor, true);
  escape();
  await user.click(button('Stay'));
  expect(factor).toBeVisible();
  escape();
  await user.click(button('Discard'));
  await user.click(button('Add Unit'));
  expect(warned()).toBe(false);
});

it('protects invalid date text, then uses the successful duplicate as the next baseline', async () => {
  const user = openPage('', { dashboard: <BottlesPage /> });
  await waitFor(() => expect(button('Add Bottle')).toBeEnabled());
  await user.click(button('Add Bottle'));
  change(field('Opened On'), '12/');
  escape();
  await user.click(button('Stay'));
  expect(field('Opened On')).toHaveValue('12/');
  change(field('Opened On'), '');
  expect(warned()).toBe(false);
  change(field('Name (brand)'), 'Reserve');
  const quantity = within(modal()).getByRole('spinbutton', { name: 'Quantity' });
  change(quantity, '4');
  await user.click(action('Save and duplicate'));
  await screen.findByText('Bottle created');
  expect(quantity).toHaveValue(1);
  expect(warned()).toBe(false);
  change(field('Location'), 'Shelf');
  await user.click(action('Close'));
  await user.click(button('Stay'));
  expect(field('Location')).toHaveValue('Shelf');
  change(field('Location'), '');
  escape();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it.each(['newInCategory=2', 'edit=42'])(
  'consumes %s without replacing a newer manual draft',
  async (query) => {
    const release = holdApiResponse('get', '/api/bottles', [buildBottle({ id: 42 })]);
    const queryClient = createTestQueryClient();
    const user = openPage('?' + query + '&keep=1', { dashboard: <BottlesPage />, queryClient });
    await waitFor(() => expect(button('Add Bottle')).toBeEnabled());
    await user.click(button('Add Bottle'));
    const name = field('Name (brand)');
    change(name, 'Manual');
    change(field('Opened On'), '12/');
    release();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    await waitFor(() => expect(window.location.search).toBe('?keep=1'));
    expect(field('Name (brand)')).toBe(name);
    expect(name).toHaveValue('Manual');
    expect(field('Opened On')).toHaveValue('12/');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(warned()).toBe(true);
    escape();
    await user.click(button('Discard'));
    expect(window.location.pathname).toBe('/admin/');
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);

it('treats a category supplied by the bottle link as initial', async () => {
  openPage('?newInCategory=2', { dashboard: <BottlesPage /> });
  await screen.findByRole('dialog');
  expect(within(modal()).getByRole('combobox')).toHaveValue('2');
  expect(warned()).toBe(false);
});

it.each([
  ['Add Category', <CategoriesPage />],
  ['Add Ingredient', <IngredientsPage />],
] as const)('protects just a collapsed translation in %s until reset', async (add, page) => {
  const user = openPage('', { dashboard: page });
  await user.click(button(add));
  const translations = action('Translations');
  await user.click(translations);
  change(field('Français'), 'Citron');
  await user.click(translations);
  escape();
  await user.click(button('Stay'));
  await user.click(translations);
  expect(field('Français')).toHaveValue('Citron');
  change(field('Français'), '');
  expect(warned()).toBe(false);
  escape();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('keeps the missing type error on cancelled discard', async () => {
  const user = openPage('', { dashboard: <CategoriesPage /> });
  await user.click(button('Add Category'));
  change(field('Name'), 'House');
  await user.selectOptions(within(modal()).getByRole('combobox'), 'Other...');
  change(field('Custom type'), '  ');
  await user.click(action('Save'));
  await user.click(action('Cancel'));
  await user.click(button('Stay'));
  expect(screen.getByText('Choose or enter a type with a name.')).toBeVisible();
  expect(field('Custom type')).toHaveValue('  ');
});

it('guards the initial type, a switch to editing, reset and the manager close separately', async () => {
  const user = openPage('', { dashboard: <CategoriesPage /> });
  await user.click(button('Manage Types'));
  change(field('Type Name'), 'HOUSE');
  const edit = (await within(modal()).findAllByRole('button', { name: 'Edit' }))[0]!;
  await user.click(edit);
  await user.click(button('Stay'));
  expect(field('Type Name')).toHaveValue('HOUSE');
  await user.click(edit);
  await user.click(button('Discard'));
  expect(warned()).toBe(false);
  await user.click(
    within(modal())
      .getAllByRole('button')
      .find((b) => b.getAttribute('aria-pressed') === 'false')!,
  );
  await user.click(action('Cancel'));
  await user.click(button('Stay'));
  await user.click(action('Close'));
  await user.click(button('Discard'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(warned()).toBe(false);
});

it.each([
  [true, 200],
  [false, 200],
  [true, 409],
] as const)(
  'locks only the type being deleted (already editing=%s, HTTP %i)',
  async (editing, status) => {
    mockApiResponse('get', '/api/category-types', [
      buildCategoryTypeListItem({ name: 'HOUSE', _count: { categories: 0 } }),
      buildCategoryTypeListItem({ name: 'OTHER', _count: { categories: 1 } }),
    ]);
    const release = holdApiResponse(
      'delete',
      '/api/category-types/:name',
      { error: 'Already used' },
      status,
    );
    const request = captureRequest('delete', '/api/category-types/:name');
    const user = openPage('', { dashboard: <CategoriesPage /> });
    await user.click(button('Manage Types'));
    const [target, other] = await within(modal()).findAllByRole('button', { name: 'Edit' });
    if (editing) {
      await user.click(target!);
      change(field('Français'), 'Maison');
    }
    await user.click(action('Delete'));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    await request.url;
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect.soft(target).toBeDisabled();
    expect(other).toBeEnabled();
    if (editing) {
      expect.soft(field('Français')).toBeDisabled();
      await user.type(field('Français'), ' tardive');
      expect.soft(field('Français')).toHaveValue('Maison');
    } else {
      await user.click(target!);
      expect.soft(field('Type Name')).toBeEnabled();
      change(field('Type Name'), 'New');
    }
    release();
    await waitFor(() => expect(target).toBeEnabled());
    if (status === 409) {
      expect(await screen.findByText('Already used')).toBeVisible();
      expect(action('Dismiss error')).toHaveFocus();
      expect(field('Français')).toBeEnabled();
      expect(field('Français')).toHaveValue('Maison');
    } else {
      await screen.findByText('Type deleted');
      expect(field('Type Name')).toHaveValue(editing ? '' : 'New');
    }
    expect(warned()).toBe(!editing || status === 409);
    expect(request.count()).toBe(1);
  },
);

it.each([200, 409])('keeps a new type draft after remount during DELETE %i', async (status) => {
  const queryClient = createTestQueryClient();
  mockApiResponse('get', '/api/category-types', [
    buildCategoryTypeListItem({ name: 'HOUSE', _count: { categories: 0 } }),
  ]);
  const release = holdApiResponse(
    'delete',
    '/api/category-types/:name',
    { error: 'Old refusal' },
    status,
  );
  const request = captureRequest('delete', '/api/category-types/:name');
  const user = openPage('', { dashboard: <CategoriesPage />, queryClient });
  await user.click(button('Manage Types'));
  await user.click(await within(modal()).findByRole('button', { name: 'Delete' }));
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  await request.url;
  expect(action('Edit')).toBeDisabled();
  await user.click(action('Close'));
  await user.click(button('Manage Types'));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  change(field('Type Name'), 'New');
  release();
  await waitFor(() => expect(queryClient.isMutating()).toBe(0));
  expect(request.count()).toBe(1);
  expect(screen.queryByText('Old refusal')).toBeNull();
  expect(field('Type Name')).toHaveValue('New');
  escape();
  await user.click(button('Stay'));
  expect(field('Type Name')).toHaveValue('New');
});

it('protects custom emoji before and after applying it, then clears on save', async () => {
  const user = openPage('', { dashboard: <IngredientsPage /> });
  await user.click(button('Add Ingredient'));
  await user.type(field('Custom emoji'), '🥝');
  expect(warned()).toBe(true);
  await user.keyboard('{Enter}');
  escape();
  await user.click(button('Stay'));
  change(field('Name'), 'Kiwi');
  await user.click(action('Save'));
  await screen.findByText('Ingredient created');
  expect(warned()).toBe(false);
});

it.each([201, 409])(
  'restores focus when a bottle save overlaps a discard question (%i)',
  async (status) => {
    const user = openPage('bottles', { bottles: <BottlesPage /> });
    const release = holdApiResponse(
      'post',
      '/api/bottles',
      status === 201 ? buildBottle() : { error: 'Already used' },
      status,
    );
    const request = captureRequest('post', '/api/bottles');
    const opener = button('Add Bottle');
    await waitFor(() => expect(opener).toBeEnabled());
    const overflow = document.body.style.overflow;
    opener.focus();
    await user.keyboard('{Enter}');
    change(field('Name (brand)'), 'Reserve');
    const save = action('Save');
    await user.click(save);
    await request.body;
    await waitFor(() => expect(save).toBeDisabled());
    escape();
    expect(button('Stay')).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    if (status === 201) {
      release();
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(opener).toHaveFocus();
      expect(document.body.style.overflow).toBe(overflow);
      await user.tab();
      expect(screen.getByLabelText('Search bottles')).toHaveFocus();
    } else {
      await user.keyboard('{Enter}');
      expect(action('Close')).toHaveFocus();
      expect(document.body.style.overflow).toBe('hidden');
      release();
      await screen.findByText('Already used');
      expect(action('Dismiss error')).toHaveFocus();
    }
    expect(request.count()).toBe(1);
  },
);

it('keeps focus on Stay until a pending refusal can be shown in the parent dialog', async () => {
  const user = openPage('', { dashboard: <MenusPage /> });
  const release = holdApiResponse('post', '/api/menus', { error: 'Already used' }, 409);
  const request = captureRequest('post', '/api/menus');
  await user.click(button('Add Menu'));
  change(field('Name'), 'Autumn');
  change(field('Menu address'), 'autumn');
  await user.click(action('Save'));
  await request.body;
  await waitFor(() => expect(field('Name')).toBeDisabled());
  escape();
  const stay = button('Stay');
  expect(stay).toHaveFocus();
  release();
  await screen.findByText('Already used');
  expect(stay).toHaveFocus();
  await user.click(stay);
  expect(action('Dismiss error')).toHaveFocus();
  expect(field('Name')).toHaveValue('Autumn');
  expect(request.count()).toBe(1);
});

it('honours Back while a menu is saved instead of opening its editor', async () => {
  history.pushState({ idx: 0 }, '', '/admin/units');
  const user = openPage('', { dashboard: <MenusPage /> });
  const release = holdApiResponse('post', '/api/menus', buildMenu({ id: 9 }), 201);
  const writes = captureRequest('post', '/api/menus');
  const editor = captureRequest('get', '/api/menus/9');
  await user.click(button('Add Menu'));
  change(field('Name'), 'Autumn');
  change(field('Menu address'), 'autumn');
  await user.click(action('Save'));
  await writes.body;
  history.back();
  await screen.findByRole('alertdialog');
  await waitFor(() => expect(history.state.idx).toBe(1));
  release();
  await screen.findByText('Unit list');
  expect(location.pathname).toBe('/admin/units');
  expect(history.state.idx).toBe(0);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect([writes.count(), editor.count()]).toEqual([1, 0]);
});

it('does not ask on a successful menu redirect after a 409', async () => {
  const user = openPage('', { dashboard: <MenusPage /> });
  mockApiError('post', '/api/menus', 409, 'Conflict');
  await user.click(button('Add Menu'));
  change(field('Name'), 'Autumn');
  change(field('Menu address'), 'fall');
  await user.click(action('Save'));
  await screen.findByText('Conflict');
  escape();
  await user.click(button('Stay'));
  expect(action('Dismiss error')).toBeVisible();
  mockApiResponse('post', '/api/menus', buildMenu({ id: 9 }), 201);
  change(field('Menu address'), 'autumn');
  await user.click(action('Save'));
  await waitFor(() => expect(window.location.pathname).toBe('/admin/menus/9'));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(warned()).toBe(false);
});

it.each(['leave', 'edit', 'cancel'])(
  'keeps the user decision after a late rename refusal on %s',
  async (mode) => {
    mockApiResponse(
      'get',
      '/api/menus/3',
      buildMenu({ id: 3, sections: [buildMenuSection({ name: 'Classics' })] }),
    );
    const release = holdApiResponse(
      'put',
      '/api/menu-sections/sections/:id',
      { error: 'Conflict' },
      409,
    );
    const request = captureRequest('put', '/api/menu-sections/sections/:id');
    const { user, finish } = openWithDelayedPage('menus/3');
    await user.click(await screen.findByRole('button', { name: 'Rename Classics' }));
    const name = screen.getByRole('textbox', { name: 'Section name' });
    change(name, 'Drinks');
    fireEvent.submit(name.closest('form')!);
    await request.body;
    expect(name).toBeDisabled();
    if (mode === 'cancel') {
      await user.click(button('Cancel'));
      expect(button('Stay')).toHaveFocus();
    } else {
      await user.click(link('Units'));
      await user.click(button('Leave'));
      expect(window.location.pathname).toBe('/admin/units');
    }
    release();
    await screen.findByText('Conflict');
    await waitFor(() => expect(name).toBeEnabled());
    expect(name).toHaveValue('Drinks');
    if (mode === 'cancel') {
      expect(button('Stay')).toHaveFocus();
      await user.click(button('Stay'));
      expect(warned()).toBe(true);
      await user.click(button('Cancel'));
      await user.click(button('Discard'));
      expect(warned()).toBe(false);
    } else {
      if (mode === 'edit') {
        await act(async () => {
          change(name, 'Newer');
        });
        await waitFor(() => expect(window.location.pathname).toBe('/admin/menus/3'));
      }
      await finish();
      if (mode === 'edit') {
        expect(name).toHaveValue('Newer');
        await user.click(link('Units'));
        await user.click(button('Leave'));
      }
      await screen.findByText('Unit list');
    }
    expect(request.count()).toBe(1);
  },
);

it('keeps a failed inline rename until explicitly discarded', async () => {
  mockApiResponse(
    'get',
    '/api/menus/3',
    buildMenu({ id: 3, sections: [buildMenuSection({ name: 'Classics' })] }),
  );
  mockApiError('put', '/api/menu-sections/sections/:id', 409, 'Conflict');
  const user = openPage('menus/3');
  await user.click(await screen.findByRole('button', { name: 'Rename Classics' }));
  const name = screen.getByRole('textbox', { name: 'Section name' });
  change(name, 'Drinks');
  fireEvent.submit(name.closest('form')!);
  await screen.findByText('Conflict');
  expect(name).toBeInTheDocument();
  expect(name).toHaveValue('Drinks');
  expect(warned()).toBe(true);
});

it('guards local section changes independently of menu information and inline renaming', async () => {
  history.pushState({ idx: 0 }, '', '/admin/units');
  mockApiResponse(
    'get',
    '/api/menus/3',
    buildMenu({ id: 3, sections: [buildMenuSection({ name: 'Classics' })] }),
  );
  const user = openPage('menus/3');
  const description = await screen.findByRole('textbox', { name: 'Description' });
  const original = (description as HTMLTextAreaElement).value;
  change(description, 'Special menu');
  await user.click(button('Rename Classics'));
  const name = screen.getByRole('textbox', { name: 'Section name' });
  change(name, 'Drinks');
  expect(warned()).toBe(true);
  await user.click(button('Add a section'));
  escape();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await user.click(button('Add a section'));
  change(field('Section name'), 'Others');
  history.back();
  await screen.findByRole('alertdialog');
  await waitFor(() => expect(history.state.idx).toBe(1));
  await user.click(button('Stay'));
  expect(description).toHaveValue('Special menu');
  expect(name).toHaveValue('Drinks');
  expect(field('Section name')).toHaveValue('Others');
  await user.click(action('Cancel'));
  const go = vi.spyOn(history, 'go');
  try {
    history.back();
    await waitFor(() => expect(go).toHaveBeenCalledWith(1));
    await waitFor(() => expect(history.state.idx).toBe(1));
  } finally {
    go.mockRestore();
  }
  expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
  expect(field('Section name')).toHaveValue('Others');
  await user.click(button('Discard'));
  expect(name).toHaveValue('Drinks');
  expect(warned()).toBe(true);
  await user.click(button('Cancel'));
  await user.click(button('Discard'));
  expect(warned()).toBe(true);
  change(description, original);
  expect(warned()).toBe(false);
  history.back();
  await screen.findByText('Unit list');
  expect(location.pathname).toBe('/admin/units');
});

async function submitSection(creating: boolean) {
  const section = buildMenuSection({ id: 41, menuId: 3, name: 'First' });
  const menu = buildMenu({ id: 3, sections: creating ? [] : [{ ...section, name: 'Old' }] });
  mockApiResponse('get', '/api/menus/3', menu);
  const method = creating ? 'post' : 'put';
  const path = creating ? '/api/menu-sections/menu/3/sections' : '/api/menu-sections/sections/41';
  const release = holdApiResponse(method, path, section, creating ? 201 : 200);
  const request = captureRequest(method, path);
  const queryClient = createTestQueryClient();
  const user = openPage('menus/3', { queryClient });
  const description = await screen.findByRole('textbox', { name: 'Description' });
  change(description, 'Keep this');
  const overflow = document.body.style.overflow;
  const trigger = button(creating ? 'Add a section' : 'Rename Old');
  trigger.focus();
  await user.keyboard('{Enter}');
  const input = screen.getByRole('textbox', { name: 'Section name' });
  change(input, 'First');
  await user.keyboard('{Enter}');
  expect(await request.body).toEqual({ name: 'First' });
  await waitFor(() => expect(input).toBeDisabled());
  const finish = async () => {
    mockApiResponse('get', '/api/menus/3', { ...menu, sections: [section] });
    const refreshed = captureRequest('get', '/api/menus/3');
    release();
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(refreshed.count()).toBe(1);
    expect(request.count()).toBe(1);
  };
  return { user, trigger, description, overflow, finish };
}

it.each(['create', 'rename', 'elsewhere'])(
  'restores section focus only if lost on success (%s)',
  async (mode) => {
    const creating = mode === 'create';
    const { user, trigger, description, overflow, finish } = await submitSection(creating);
    if (creating) escape();
    else await user.click(button('Cancel'));
    expect(button('Stay')).toHaveFocus();
    if (mode === 'elsewhere') {
      await user.keyboard('{Enter}');
      description.focus();
    }
    await finish();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.style.overflow).toBe(overflow);
    expect(description).toHaveValue('Keep this');
    expect(warned()).toBe(true);
    if (creating) {
      expect(trigger).toHaveFocus();
      await user.tab();
    }
    expect(mode === 'elsewhere' ? description : button('Rename First')).toHaveFocus();
  },
);

it.each(['Stay', 'Leave'])(
  'only returns to the saved section trigger on %s after Back',
  async (choice) => {
    history.pushState({ idx: 0 }, '', '/admin/units');
    const { user, trigger, description, overflow, finish } = await submitSection(true);
    const focused = vi.fn();
    trigger.addEventListener('focus', focused);
    history.back();
    const question = await screen.findByRole('alertdialog');
    await waitFor(() => expect(history.state.idx).toBe(1));
    const stay = button('Stay');
    expect(stay).toHaveFocus();
    await finish();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('alertdialog')).toBe(question);
    expect(stay).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    expect(description).toHaveValue('Keep this');
    expect(focused).not.toHaveBeenCalled();
    await user.click(button(choice));
    expect(document.body.style.overflow).toBe(overflow);
    if (choice === 'Leave') {
      await screen.findByText('Unit list');
      expect(history.state.idx).toBe(0);
      expect(focused).not.toHaveBeenCalled();
      return;
    }
    expect(history.state.idx).toBe(1);
    expect(warned()).toBe(true);
    expect(trigger).toHaveFocus();
    await user.tab();
    expect(button('Rename First')).toHaveFocus();
  },
);

// Store every successful POST, including unintended duplicates. The editor must
// read the resulting list back after the last mutation in the menu queue.
function mockSectionCreation() {
  const menu = buildMenu({ id: 3 });
  const reads: MenuSection[][] = [];
  const posts: Record<string, unknown>[] = [];
  let next: Promise<201 | 409> | undefined;
  const hold = () => {
    let release!: (status: 201 | 409) => void;
    next = new Promise<201 | 409>((resolve) => {
      release = resolve;
    });
    return release;
  };
  server.use(
    http.get('/api/menus/3', () => {
      reads.push([...menu.sections]);
      return HttpResponse.json(menu);
    }),
    http.post('/api/menu-sections/menu/3/sections', async ({ request }) => {
      const body = await readJsonObject(request);
      posts.push(body);
      const response = next;
      next = undefined;
      if ((await response) === 409) return errorResponse(409, 'Simulated refusal');
      const position = menu.sections.length;
      const section = buildMenuSection({
        id: 41 + position,
        menuId: 3,
        position,
        name: String(body.name),
      });
      menu.sections.push(section);
      const previousVersion = menu.compositionVersion;
      menu.compositionVersion = `version-${position + 2}`;
      return HttpResponse.json(
        { ...section, composition: { previousVersion, version: menu.compositionVersion } },
        { status: 201 },
      );
    }),
  );
  return { hold, posts, reads };
}

async function openSectionEditor(language = 'en') {
  await i18n.changeLanguage(language);
  const queryClient = createTestQueryClient();
  const api = mockSectionCreation();
  const user = openPage('menus/3', { queryClient });
  const trigger = await screen.findByRole('button', {
    name: language === 'en' ? 'Add a section' : 'Ajouter une section',
  });
  const events = vi.fn();
  const open = async (value: string) => {
    trigger.focus();
    await user.keyboard('{Enter}');
    const input = within(modal()).getByRole('textbox');
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    input.closest('form')!.addEventListener('submit', events);
    change(input, value);
    return input;
  };
  const mutations = () =>
    queryClient
      .getMutationCache()
      .findAll({ mutationKey: qk.menu(3) })
      .map(({ state }) => (state.isPaused ? 'queued' : state.status));
  const drain = async () => {
    await waitFor(() => expect(queryClient.isMutating() + queryClient.isFetching()).toBe(0));
    expect(queryClient.getQueryData<MenuDetail>(qk.menu(3))?.sections).toEqual(api.reads.at(-1));
  };
  return { user, trigger, open, events, mutations, ...api, drain };
}

const firstSection = buildMenuSection({ id: 41, menuId: 3, name: 'First', position: 0 });
const secondSection = (name: string) => buildMenuSection({ id: 42, menuId: 3, name, position: 1 });

it.each(['same turn', 'click', 'double click', 'two Enter presses'])(
  'creates one section per draft with %s',
  async (gesture) => {
    const { user, open, events, mutations, hold, posts, reads, drain } = await openSectionEditor();
    const release = hold();
    const input = await open('  First ');
    const create = action('Create');
    if (gesture === 'same turn') {
      act(() => {
        fireEvent.submit(input.closest('form')!);
        fireEvent.submit(input.closest('form')!);
      });
    } else if (gesture === 'click') await user.click(create);
    else if (gesture === 'double click') await user.dblClick(create);
    else await user.keyboard('{Enter}{Enter}');

    await waitFor(() => expect(posts).toHaveLength(1));
    const pending = mutations();
    expect(events).toHaveBeenCalledTimes(gesture === 'same turn' ? 2 : 1);
    await waitFor(() => expect(create).toBeDisabled());
    expect(reads).toEqual([[]]);
    release(201);
    await drain();
    expect({ pending, settled: mutations(), posts, reads }).toEqual({
      pending: ['pending'],
      settled: ['success'],
      posts: [{ name: 'First' }],
      reads: [[], [firstSection]],
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);

it.each([
  ['en', 'Dismiss error', 'Create', 'First'],
  ['fr', 'Masquer l’erreur', 'Créer', 'Next'],
] as const)(
  'allows an explicit section retry after refusal in %s',
  async (language, dismiss, create, name) => {
    const { user, open, events, mutations, hold, posts, reads, drain } =
      await openSectionEditor(language);
    const input = await open('   ');
    await user.keyboard('{Enter}');
    expect(events).toHaveBeenCalledTimes(1);
    expect(mutations()).toEqual([]);
    expect(posts).toEqual([]);
    const release = hold();
    change(input, 'First');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(posts).toHaveLength(1));
    release(409);
    await drain();
    const alert = within(modal()).getByRole('alert');
    await waitFor(() => expect(alert).toHaveTextContent('Simulated refusal'));
    expect(screen.getAllByText('Simulated refusal')).toHaveLength(1);
    expect(input).toHaveValue('First');
    expect(action(dismiss)).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(alert).toBeEmptyDOMElement();
    expect(action(create)).toHaveFocus();
    expect(input).toHaveValue('First');
    if (name !== 'First') change(input, name);
    expect(events).toHaveBeenCalledTimes(2);
    expect(mutations()).toEqual(['error']);
    expect(posts).toEqual([{ name: 'First' }]);
    expect(reads).toEqual([[], []]);
    await user.keyboard('{Enter}');
    await drain();
    expect(events).toHaveBeenCalledTimes(3);
    expect(mutations()).toEqual(['error', 'success']);
    expect(posts).toEqual([{ name: 'First' }, { name }]);
    expect(reads).toEqual([[], [], [{ ...firstSection, name }]]);
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);

it.each(['First', 'Next'])(
  'reads back each deliberate section creation ending with %s',
  async (name) => {
    const { user, trigger, open, events, mutations, posts, reads, drain } =
      await openSectionEditor();
    await open('First');
    await user.keyboard('{Enter}');
    await drain();
    expect(trigger).toHaveFocus();
    expect(reads).toEqual([[], [firstSection]]);
    await open(name);
    await user.keyboard('{Enter}');
    await drain();
    expect(events).toHaveBeenCalledTimes(2);
    expect(mutations()).toEqual(['success', 'success']);
    expect(posts).toEqual([{ name: 'First' }, { name }]);
    expect(reads).toEqual([[], [firstSection], [firstSection, secondSection(name)]]);
    expect(trigger).toHaveFocus();
  },
);

async function reopenDuringCreation(name: string, language = 'en') {
  const editor = await openSectionEditor(language);
  const { user, trigger, open, hold, posts, mutations } = editor;
  const release = hold();
  await open('First');
  await user.keyboard('{Enter}');
  await waitFor(() => expect(posts).toEqual([{ name: 'First' }]));
  escape();
  expect(button(language === 'en' ? 'Stay' : 'Rester')).toHaveFocus();
  await user.tab();
  expect(button(language === 'en' ? 'Discard' : 'Abandonner')).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(trigger).toHaveFocus();
  const input = await open(name);
  expect(mutations()).toEqual(['pending']);
  return { ...editor, input, release };
}

it.each([
  ['en', 201],
  ['en', 409],
  ['fr', 201],
  ['fr', 409],
] as const)(
  'keeps the reopened section draft in %s after a late simulated %i',
  async (language, status) => {
    const { user, input, events, release, mutations, posts, reads, drain } =
      await reopenDuringCreation('Next', language);
    release(status);
    await drain();
    const saved = status === 201 ? [firstSection] : [];
    expect(reads).toEqual([[], saved]);
    expect(input).toHaveValue('Next');
    expect(input).toHaveFocus();
    expect(within(modal()).getByRole('alert')).toBeEmptyDOMElement();
    expect(screen.queryByText('Simulated refusal')).toBeNull();
    escape();
    expect(button(language === 'en' ? 'Stay' : 'Rester')).toHaveFocus();
    await user.keyboard('{Enter}');
    // jsdom can use the dialog fallback instead of native input restoration.
    expect(modal().contains(document.activeElement)).toBe(true);
    expect(input).toHaveValue('Next');
    expect(events).toHaveBeenCalledTimes(1);
    expect(posts).toEqual([{ name: 'First' }]);
    await user.click(action(language === 'en' ? 'Create' : 'Créer'));
    await drain();
    expect(events).toHaveBeenCalledTimes(2);
    expect(mutations()).toEqual([status === 201 ? 'success' : 'error', 'success']);
    expect(posts).toEqual([{ name: 'First' }, { name: 'Next' }]);
    expect(reads).toEqual([
      [],
      saved,
      [...saved, status === 201 ? secondSection('Next') : { ...firstSection, name: 'Next' }],
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(warned()).toBe(false);
  },
);

it.each([201, 409] as const)(
  'keeps the queued homonymous draft locked after a late simulated %i',
  async (status) => {
    const { user, input, events, release, hold, mutations, posts, reads, drain } =
      await reopenDuringCreation('First');
    const finish = hold();
    await user.keyboard('{Enter}');
    const cancel = action('Cancel');
    cancel.focus();
    expect(mutations()).toEqual(['pending', 'queued']);
    expect(posts).toEqual([{ name: 'First' }]);
    release(status);
    await waitFor(() => expect(posts).toHaveLength(2));
    const previous = status === 201 ? 'success' : 'error';
    expect(mutations()).toEqual([previous, 'pending']);
    expect(reads).toEqual([[]]);
    expect(input).toHaveValue('First');
    expect(cancel).toHaveFocus();
    expect(within(modal()).getByRole('button', { busy: true })).toBeDisabled();
    expect(within(modal()).getByRole('alert')).toBeEmptyDOMElement();
    // Reach the handler even with the submit button disabled.
    expect(fireEvent.submit(input.closest('form')!)).toBe(false);
    expect(events).toHaveBeenCalledTimes(3);
    const pending = mutations();
    finish(201);
    await drain();
    expect({ pending, settled: mutations(), posts, reads }).toEqual({
      pending: [previous, 'pending'],
      settled: [previous, 'success'],
      posts: [{ name: 'First' }, { name: 'First' }],
      reads: [[], status === 201 ? [firstSection, secondSection('First')] : [firstSection]],
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);

it('invalidates an old close request when another field changes under an incomplete date', async () => {
  const user = openPage('', { dashboard: <BottlesPage /> });
  await waitFor(() => expect(button('Add Bottle')).toBeEnabled());
  await user.click(button('Add Bottle'));
  change(field('Opened On'), '12/');
  escape();
  expect(button('Stay')).toHaveFocus();
  change(field('Location'), 'Shelf');
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(field('Location')).toHaveValue('Shelf');
  escape();
  await user.click(button('Discard'));
  expect(warned()).toBe(false);
});

it('detaches an abandoned save without closing the next draft', async () => {
  const user = openPage('', { dashboard: <IngredientsPage /> });
  const release = holdApiResponse('post', '/api/ingredients', { id: 4, name: 'Kiwi' }, 201);
  const request = captureRequest('post', '/api/ingredients');
  await user.click(button('Add Ingredient'));
  change(field('Name'), 'Kiwi');
  await user.click(action('Save'));
  await request.body;
  expect(field('Name')).toBeDisabled();
  escape();
  await user.click(button('Discard'));
  await user.click(button('Add Ingredient'));
  change(field('Name'), 'Peach');
  expect(within(modal()).getByRole('button', { busy: true })).toBeDisabled();
  release();
  await waitFor(() => expect(action('Save')).toBeEnabled());
  expect(field('Name')).toHaveValue('Peach');
  expect(warned()).toBe(true);
  expect(request.count()).toBe(1);
});

it('preserves new token edits while saving and keeps the selected defaults clean', async () => {
  const secret = 'synthetic-only-token';
  const user = openPage('settings');
  const name = await screen.findByRole('textbox', { name: 'Token name' });
  const scope = screen.getByRole('combobox', { name: 'Access' });
  await user.selectOptions(scope, 'READ_WRITE');
  await user.click(link('Units'));
  await user.click(button('Stay'));
  const release = holdApiResponse(
    'post',
    '/api/api-tokens',
    { ...buildApiToken(), token: secret },
    201,
  );
  const request = captureRequest('post', '/api/api-tokens');
  change(name, 'First');
  await user.click(button('Create token'));
  await request.body;
  change(name, 'Second');
  release();
  await screen.findByLabelText('New token');
  expect(name).toHaveValue('Second');
  expect(warned()).toBe(true);
  await user.click(link('Units'));
  await user.click(button('Stay'));
  expect(name).toHaveValue('Second');
  change(name, '');
  expect(warned()).toBe(false);
  await user.click(link('Units'));
  await screen.findByText('Unit list');
  expect(request.count()).toBe(1);
  expect(JSON.stringify(window.history.state)).not.toContain(secret);
  const calls = vi.mocked(localStorage.setItem).mock.calls;
  expect(JSON.stringify(calls)).not.toContain(secret);
  // Positive control on the test double only. Even removal cannot hide a write.
  localStorage.setItem('test-control', secret);
  localStorage.removeItem('test-control');
  expect(JSON.stringify(calls)).toContain(secret);
});
