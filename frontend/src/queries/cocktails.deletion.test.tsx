import { onlineManager } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import * as forms from 'react-hook-form';
import { Link } from 'react-router-dom';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import BottlesPage from '../pages/admin/BottlesPage';
import { bottles as bottlesApi } from '../services/api';
import { storeSessionToken } from '../services/sessionToken';
import {
  buildBottle,
  buildCategoryListItem,
  buildCocktailIngredient,
  buildUnit,
} from '../test/factories';
import { clearToasts } from '../test/feedback';
import { getFileInput } from '../test/fileInput';
import { server } from '../test/msw/server';
import {
  captureRequest,
  holdApiResponse,
  mockApiError,
  mockApiResponse,
  mockItemInUse,
  type ApiMethod,
} from '../test/msw/utils';
import { act, screen, waitFor, within } from '../test/test-utils';
import {
  button,
  change,
  link,
  openPage,
  recipe,
  resumeDraft,
  warned,
} from '../test/unsavedChanges';
import type { Bottle } from '../types';
import { bottleDeletions, refreshBottleStock } from './bottles';
import * as cocktails from './cocktails';
import { qk } from './keys';
import { createQueryClient } from './queryClient';

// Allow spying on the real hook without changing the read-only module namespace.
vi.mock(import('react-hook-form'), async (original) => ({ ...(await original()) }));

afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  clearToasts();
});

const seven = buildBottle({ id: 7, name: 'Beefeater' });
const eight = buildBottle({ id: 8, name: 'Tanqueray' });
const nine = buildBottle({ id: 9, name: 'Juniper' });
const bottles = [seven, eight, nine];
const stock = '/api/bottles';
const item = stock + '/7';
const path = '/api/cocktails/42';
const impact = { cocktails: [], bottles: [], menus: [] };
// Each recipe saved elsewhere has its own version, as on the server (C-102)
const elsewhere = { recipeVersion: 'changed-elsewhere' };
const notice = 'The deleted bottle was removed from your draft’s preferences. You can save now.';
const box = (bottle: Bottle) => screen.queryByRole('checkbox', { name: bottle.name });
const nameField = () => screen.getByRole('textbox', { name: /Name/ });
const description = () => screen.getByRole('textbox', { name: 'Description' });
const notes = () => screen.getByRole('textbox', { name: 'Notes' });

// Keep only the identity of the synthetic login, never a request header.
function observeLogin(method: ApiMethod, url: string) {
  const attempts: string[] = [];
  server.use(
    http[method](url, ({ request }) => {
      const header = request.headers.get('Authorization');
      attempts.push(
        header === 'Bearer admin-token' ? 'A' : header === 'Bearer replacement' ? 'B' : 'other',
      );
    }),
  );
  return attempts;
}

function drink(...preferences: Bottle[]) {
  return {
    ...recipe,
    ingredients: [
      buildCocktailIngredient({
        id: 1,
        cocktailId: 42,
        position: 0,
        sourceType: 'CATEGORY',
        categoryId: 1,
        category: seven.category,
        ingredient: null,
        preferredBottles: preferences.map((bottle) => ({
          id: bottle.id === 7 ? 8 : bottle.id === 8 ? 7 : 9,
          cocktailIngredientId: 1,
          bottleId: bottle.id,
          bottle,
        })),
      }),
    ],
  };
}

function expected(ids: number[], quantity = 2) {
  return {
    name: 'Summer',
    description: null,
    ingredients: [
      { sourceType: 'CATEGORY', categoryId: 1, quantity, unitId: 1, preferredBottleIds: ids },
    ],
  };
}

async function addCategory(user: ReturnType<typeof openPage>) {
  await user.click(button('+ Add a line'));
  const source = screen.getAllByRole('combobox', { name: 'Source' }).at(-1)!;
  await user.selectOptions(source, 'CATEGORY');
  const row = within(source.closest('li')!);
  await user.selectOptions(row.getByRole('combobox', { name: 'Category' }), '1');
  change(row.getByRole('spinbutton', { name: 'Qty' }), '2');
}

type Client = ReturnType<typeof createQueryClient>;

function pendingDetail(client: Client) {
  const request = client.getQueryCache().find({ queryKey: qk.cocktail(42) })!.promise;
  expect(request).toBeDefined();
  return request;
}

// A fresh GET can share exactly the same data as the stale entry.
function holdEarlierRead(client: Client, initial: typeof recipe) {
  const observed = vi.spyOn(cocktails, 'useCocktail');
  const release = holdApiResponse('get', path, initial);
  const started = captureRequest('get', path);
  return async () => {
    await started.url;
    const pending = pendingDetail(client);
    expect(observed.mock.results.at(-1)?.value.isStale).toBe(true);
    return async () => {
      expect(pendingDetail(client)).toBe(pending);
      await act(async () => {
        release();
        await expect(pending).resolves.toEqual(initial);
      });
      await waitFor(() => expect(observed.mock.results.at(-1)?.value.isStale).toBe(false));
      expect(observed.mock.results.at(-1)?.value.data).toEqual(initial);
      expect(client.getQueryState(qk.cocktail(42))?.fetchStatus).toBe('idle');
      expect(started.count()).toBe(1);
    };
  };
}

// Keep the real confirmation provider and admin navigation mounted when
// leaving Bottles before its impact preview has opened the dialog.
async function duringPreview({
  initial = drink(seven, eight),
  create = false,
  status = 200,
  deleted: success = true,
  stayOnBottles = false,
  twice = false,
  staleName = '',
} = {}) {
  const queryClient = createQueryClient();
  if (staleName)
    queryClient.setQueryData(qk.cocktail(42), { ...initial, name: staleName }, { updatedAt: 1 });
  const watch = vi.spyOn(forms, 'useWatch');
  const draft = () =>
    watch.mock.results
      .map(({ value }) => value)
      .reverse()
      .find((value) => !!value && typeof value === 'object' && 'ingredients' in value);
  mockApiResponse('get', stock, bottles);
  mockApiResponse('get', '/api/categories', [buildCategoryListItem({ id: 1 })]);
  mockApiResponse('get', '/api/units', [buildUnit({ id: 1, abbreviation: 'cl' })]);
  const preview = holdApiResponse('get', item + '/deletion-impact', impact);
  const started = captureRequest('get', item + '/deletion-impact');
  const secondPreview = holdApiResponse('get', stock + '/8/deletion-impact', impact);
  const secondStarted = captureRequest('get', stock + '/8/deletion-impact');
  const secondRelease = holdApiResponse('delete', stock + '/8', {
    message: 'Deleted',
    deleted: true,
    impact,
  });
  const second = captureRequest('delete', stock + '/8');
  const release = holdApiResponse(
    'delete',
    item,
    status === 200 ? { message: 'Deleted', deleted: success, impact } : { error: 'Old refusal' },
    status,
  );
  const deleted = captureRequest('delete', item);
  const sessions = observeLogin('delete', item);
  const user = openPage('bottles', {
    queryClient,
    drink: initial,
    bottles: <BottlesPage />,
    list: (
      <>
        <Link to="/admin/cocktails/new">Create recipe</Link>
        <Link to="/admin/cocktails/42">Edit recipe</Link>
      </>
    ),
  });
  const earlier = staleName ? holdEarlierRead(queryClient, initial) : undefined;
  const row = (await screen.findByText(seven.name)).closest('tr')!;
  await user.click(within(row).getByRole('button', { name: 'Delete' }));
  await started.url;
  if (twice) {
    const next = screen.getByText(eight.name).closest('tr')!;
    await user.click(within(next).getByRole('button', { name: 'Delete' }));
    await secondStarted.url;
  }
  const visitEditor = async () => {
    await user.click(link('Cocktails'));
    await user.click(link(create ? 'Create recipe' : 'Edit recipe'));
  };
  const openEditor = async () => {
    await visitEditor();
    const oldRead = await earlier?.();
    await screen.findByRole('textbox', { name: /Name/ });
    return oldRead;
  };
  const oldRead = stayOnBottles ? undefined : await openEditor();
  const accept = async (open: () => void) => {
    open();
    const dialog = within(await screen.findByRole('alertdialog'));
    await user.click(dialog.getByRole('button', { name: 'Delete' }));
  };
  const confirm = async (session = 'A') => {
    expect(deleted.count()).toBe(0);
    await accept(preview);
    expect((await deleted.url).search).toBe('');
    expect(sessions).toEqual([session]);
  };
  const finish = async () => {
    release();
    await screen.findByText(status === 200 ? 'Bottle deleted' : 'Old refusal');
    expect(deleted.count()).toBe(1);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  };
  const confirmSecond = async () => {
    await accept(secondPreview);
    expect((await second.url).search).toBe('');
  };
  const finishSecond = async () => {
    clearToasts();
    secondRelease();
    await screen.findByText('Bottle deleted');
    expect(second.count()).toBe(1);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  };
  return {
    user,
    queryClient,
    confirm,
    acceptPreview: () => accept(preview),
    openEditor,
    visitEditor,
    finish,
    release,
    draft,
    confirmSecond,
    finishSecond,
    secondRelease,
    oldRead,
  };
}

it.each([
  { edit: false, login: 'A' },
  { edit: true, login: 'A' },
  { edit: false, login: 'B' },
  { edit: true, login: 'B' },
])(
  'seeds the created detail after photo upload (later edit: $edit, deletion in $login)',
  async ({ edit, login }) => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const { queryClient, user, confirm, finish, draft } = await duringPreview({
      initial: drink(eight),
      create: true,
    });
    const { menus, ...created } = drink(seven, eight);
    mockApiResponse('post', '/api/cocktails', created, 201);
    const post = captureRequest('post', '/api/cocktails');
    const uploaded = holdApiResponse('post', path + '/image', {
      ...created,
      imagePath: 'spritz.png',
    });
    const upload = captureRequest('post', path + '/image');
    const reads = captureRequest('get', path);
    mockApiResponse('put', path, { ...drink(eight), name: 'Summer' });
    const put = captureRequest('put', path);
    const creationLogin = observeLogin('post', '/api/cocktails');
    const uploadLogin = observeLogin('post', path + '/image');
    const updateLogin = observeLogin('put', path);
    change(nameField(), recipe.name);
    await addCategory(user);
    await user.click(box(seven)!);
    await user.click(box(eight)!);
    await user.upload(getFileInput(), new File(['image'], 'spritz.png', { type: 'image/png' }));
    await user.click(button('Save'));
    await upload.url;
    expect(await post.body).toMatchObject({ ingredients: [{ preferredBottleIds: [7, 8] }] });
    expect([creationLogin, uploadLogin]).toEqual([['A'], ['A']]);
    if (login === 'B') localStorage.setItem('token', 'replacement');
    await confirm(login);
    mockApiResponse('get', stock, [eight, nine]);
    await finish();
    expect(screen.getByText(notice)).toBeVisible();
    expect(box(eight)).toBeChecked();
    expect(box(seven)).toBeNull();
    expect(draft()).toMatchObject({ ingredients: expected([8]).ingredients });
    expect(bottleDeletions(queryClient).getSnapshot().size).toBe(0);
    if (edit) change(description(), 'Unsaved');
    expect(queryClient.getQueryData(qk.cocktail(42))).toBeUndefined();
    uploaded();
    await waitFor(() => expect(queryClient.getQueryData(qk.cocktail(42))).toBeDefined());
    expect
      .soft(queryClient.getQueryData(qk.cocktail(42)))
      .toEqual({ ...drink(eight), menus, imagePath: 'spritz.png' });
    if (edit) {
      expect(await screen.findByDisplayValue('Unsaved')).toBeVisible();
      expect(warned()).toBe(true);
      change(description(), '');
      expect.soft(warned()).toBe(false);
      change(description(), 'Unsaved');
      await user.click(link('Cocktails'));
      await user.click(button('Leave'));
    }
    await user.click(await screen.findByRole('link', { name: 'Edit recipe' }));
    await screen.findByDisplayValue(recipe.name);
    expect(description()).toHaveValue('');
    expect.soft(draft()).toMatchObject({ ingredients: expected([8]).ingredients });
    expect(box(eight)).toBeChecked();
    expect(box(seven)).toBeNull();
    expect([post.count(), upload.count(), reads.count(), put.count()]).toEqual([1, 1, 0, 0]);
    change(nameField(), 'Summer');
    await user.click(button('Save'));
    expect.soft(await put.body).toMatchObject(expected([8]));
    expect(updateLogin).toEqual([login]);
    await screen.findByRole('link', { name: 'Edit recipe' });
    expect(put.count()).toBe(1);
  },
);

it.each([200, 400])(
  'keeps both removals through a delayed photo (%i) without duplicating creation',
  async (status) => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const { user, queryClient, draft, confirm, finish, confirmSecond, finishSecond } =
      await duringPreview({ create: true, twice: true });
    const { menus, ...created } = drink(seven, eight, nine);
    mockApiResponse('post', '/api/cocktails', created, 201);
    const post = captureRequest('post', '/api/cocktails');
    const image = path + '/image';
    const uploaded = holdApiResponse(
      'post',
      image,
      status === 200 ? { ...created, imagePath: 'spritz.png' } : { error: 'Image refused' },
      status,
    );
    const first = captureRequest('post', image);
    const updated = { ...drink(nine), description: 'Later' };
    mockApiResponse('put', path, updated);
    const put = captureRequest('put', path);
    change(nameField(), recipe.name);
    await addCategory(user);
    for (const bottle of bottles) await user.click(box(bottle)!);
    await user.upload(getFileInput(), new File(['image'], 'spritz.png', { type: 'image/png' }));
    await user.click(button('Save'));
    await first.url;
    expect(await post.body).toMatchObject({ ingredients: expected([7, 8, 9]).ingredients });
    await confirm();
    mockApiResponse('get', stock, [eight, nine]);
    await finish();
    expect(bottleDeletions(queryClient).getSnapshot().size).toBe(0);
    await confirmSecond();
    mockApiResponse('get', stock, [nine]);
    await finishSecond();
    change(description(), 'Later');
    expect(draft()).toMatchObject({ description: 'Later', ingredients: expected([9]).ingredients });
    uploaded();
    await screen.findByText('Edit Cocktail');
    expect(queryClient.getQueryData(qk.cocktail(42))).toEqual({
      ...drink(nine),
      menus,
      imagePath: status === 200 ? 'spritz.png' : null,
    });
    expect(description()).toHaveValue('Later');
    expect(warned()).toBe(true);
    expect([post.count(), first.count(), put.count()]).toEqual([1, 1, 0]);
    if (status === 400) expect(screen.getByText('spritz.png')).toBeVisible();
    mockApiResponse('post', image, { ...updated, imagePath: 'spritz.png' });
    const retry = captureRequest('post', image);
    await user.click(button('Save'));
    expect(await put.body).toMatchObject({
      description: 'Later',
      ingredients: expected([9]).ingredients,
    });
    await screen.findByRole('link', { name: 'Edit recipe' });
    expect([post.count(), put.count(), retry.count()]).toEqual([1, 1, status === 400 ? 1 : 0]);
  },
);

async function prepareWrite(
  method: 'post' | 'put',
  { status = 200, twice = false, login = 'A' } = {},
) {
  const create = method === 'post';
  const page = await duringPreview({ create, status, twice });
  if (create) {
    await addCategory(page.user);
    await page.user.click(box(seven)!);
    await page.user.click(box(eight)!);
  }
  if (login === 'A') await page.confirm();
  if (twice) await page.confirmSecond();
  change(nameField(), 'Summer');
  await page.user.click(box(nine)!);
  const url = create ? '/api/cocktails' : path;
  const saved = { ...drink(eight, nine), name: 'Summer' };
  const resume = holdApiResponse(method, url, saved, create ? 201 : 200);
  const write = captureRequest(method, url);
  const other = captureRequest(create ? 'put' : 'post', create ? path : '/api/cocktails');
  const attempts = observeLogin(method, url);
  const paused = () => page.queryClient.getMutationCache().getAll()[0]?.state.isPaused;
  const pause = async () => {
    onlineManager.setOnline(false);
    await page.user.click(button('Save'));
    await waitFor(() => expect(paused()).toBe(true));
    change(description(), 'Later');
    expect(write.count()).toBe(0);
    if (login === 'B') {
      localStorage.setItem('token', 'replacement');
      await page.confirm(login);
    }
  };
  return { ...page, saved, resume, write, other, attempts, paused, pause };
}

it.each([
  { method: 'post', login: 'A' },
  { method: 'put', login: 'A' },
  { method: 'post', login: 'B' },
  { method: 'put', login: 'B' },
] as const)(
  'filters a paused $method at dispatch in $login and protects later edits through its response',
  async ({ method, login }) => {
    const { user, finish, draft, saved, resume, write, other, attempts, pause } =
      await prepareWrite(method, { login });
    mockApiResponse('get', stock, [eight, nine]);
    mockApiResponse('get', path, drink(eight));
    await pause();
    await finish();
    expect(screen.getByText(notice)).toBeVisible();
    expect(draft()).toMatchObject({
      description: 'Later',
      ingredients: expected([8, 9]).ingredients,
    });
    expect(write.count()).toBe(0);
    await act(async () => onlineManager.setOnline(true));
    expect.soft(await write.body).toMatchObject(expected([8, 9]));
    expect(attempts).toEqual([login]);
    await user.click(box(nine)!);
    mockApiResponse('get', path, saved);
    resume();
    await waitFor(() => expect(button('Save')).toBeEnabled());
    expect(description()).toHaveValue('Later');
    expect(nameField()).toHaveValue('Summer');
    expect(box(nine)).not.toBeChecked();
    expect(box(eight)).toBeChecked();
    expect(draft()).toMatchObject({ description: 'Later', ingredients: expected([8]).ingredients });
    expect(warned()).toBe(true);
    change(description(), '');
    await user.click(box(nine)!);
    expect(warned()).toBe(false);
    expect([write.count(), other.count()]).toEqual([1, 0]);
  },
);

// Wrap the real cleanups so we can detect a subscriber that outlives its request.
function observeSubscriptions(store: ReturnType<typeof bottleDeletions>) {
  const subscribe = store.subscribe;
  const stops: Array<ReturnType<typeof vi.fn<() => void>>> = [];
  vi.spyOn(store, 'subscribe').mockImplementation((notify) => {
    const stop = vi.fn(subscribe(notify));
    stops.push(stop);
    return stop;
  });
  return () => stops.filter((stop) => !stop.mock.calls.length).length;
}

it('releases temporary listeners after invalid input and a rejected write', async () => {
  const { user, queryClient, confirm, finish } = await duringPreview({ status: 409 });
  await confirm();
  await finish();
  const active = observeSubscriptions(bottleDeletions(queryClient));
  mockApiError('put', path, 400, 'Recipe refused');
  const put = captureRequest('put', path);
  change(nameField(), '');
  await user.click(button('Save'));
  expect(put.count()).toBe(0);
  change(nameField(), 'Summer');
  await user.click(button('Save'));
  await screen.findByText('Recipe refused');
  expect(put.count()).toBe(1);
  await user.click(link('Cocktails'));
  await user.click(button('Leave'));
  await screen.findByRole('link', { name: 'Edit recipe' });
  expect(active()).toBe(0);
});

it.each([
  { method: 'post', status: 200, twice: false, leaveFirst: true, ids: [8, 9] },
  { method: 'put', status: 200, twice: false, leaveFirst: true, ids: [8, 9] },
  { method: 'put', status: 200, twice: false, leaveFirst: true, ids: [8, 9], login: 'B' },
  { method: 'put', status: 200, twice: true, leaveFirst: true, ids: [9] },
  { method: 'put', status: 200, twice: false, leaveFirst: false, ids: [8, 9] },
  { method: 'post', status: 409, twice: false, leaveFirst: true, ids: [7, 8, 9] },
  { method: 'put', status: 409, twice: false, leaveFirst: true, ids: [7, 8, 9] },
] as const)('resumes one paused $method after leaving the editor (case %#)', async (scenario) => {
  const { method, status, twice, leaveFirst, ids } = scenario;
  const login = 'login' in scenario ? scenario.login : 'A';
  const { user, queryClient, finish, finishSecond, resume, write, other, attempts, pause, paused } =
    await prepareWrite(method, { status, twice, login });
  change(description(), 'Validated');
  const store = bottleDeletions(queryClient);
  const active = observeSubscriptions(store);
  await pause();
  if (!leaveFirst) await finish();
  await user.click(link('Cocktails'));
  await user.click(button('Leave'));
  await screen.findByRole('link', { name: 'Edit recipe' });
  expect(screen.queryByRole('textbox', { name: /Name/ })).toBeNull();
  expect(paused()).toBe(true);
  expect(active()).toBe(1);
  if (leaveFirst) await finish();
  if (status === 200) {
    // The import refresh can issue a real GET while mutations are paused.
    mockApiResponse('get', stock, [eight, nine]);
    const read = captureRequest('get', stock);
    await act(async () => {
      await refreshBottleStock(queryClient);
    });
    expect(read.count()).toBe(1);
    expect([...store.getSnapshot()]).toEqual([]);
  }
  if (twice) await finishSecond();
  expect(write.count()).toBe(0);
  await act(async () => onlineManager.setOnline(true));
  expect.soft(await write.body).toMatchObject({ ...expected([...ids]), description: 'Validated' });
  expect(attempts).toEqual([login]);
  expect(active()).toBe(0);
  resume();
  await waitFor(() => expect(queryClient.isMutating()).toBe(0));
  expect(link('Edit recipe')).toBeVisible();
  expect([write.count(), other.count()]).toEqual([1, 0]);
});

function holdLostResponse() {
  let release!: () => void;
  const lost = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.put(path, async () => {
      await lost;
      return HttpResponse.error();
    }),
  );
  return release;
}

function retrySave(user: ReturnType<typeof openPage>, put: ReturnType<typeof captureRequest>) {
  return async (next: typeof recipe, ids?: number[]) => {
    expect(put.count()).toBe(1);
    expect(button('Save')).toBeEnabled();
    mockApiResponse('get', path, next);
    mockApiResponse('put', path, next);
    const retry = captureRequest('put', path);
    await user.click(button('Save'));
    expect(await retry.body).toMatchObject({
      ingredients: ids ? expected(ids).ingredients : [],
      instructions: next.instructions.map(({ text }) => ({ text })),
      name: next.name,
      description: next.description,
      notes: next.notes,
    });
    await screen.findByRole('link', { name: 'Edit recipe' });
    expect([put.count(), retry.count()]).toEqual([1, 1]);
    expect(warned()).toBe(false);
  };
}

function waitForRemainingStock(client: Client) {
  return waitFor(() =>
    expect(client.getQueryData(qk.bottles)).toMatchObject({ bottles: [eight, nine] }),
  );
}

// Wait for the query observer to render the new data as well as the cache write.
async function renderDetail(deliver: () => void, fresh: typeof recipe) {
  const observed = vi.spyOn(cocktails, 'useCocktail');
  deliver();
  await waitFor(() => expect(observed.mock.results.at(-1)?.value.data).toEqual(fresh));
}

async function finishDelayedSave(respond: () => void) {
  respond();
  await screen.findByText('Cocktail updated');
  await waitFor(() => {
    if (window.location.pathname === editing.location) expect(button('Save')).toBeEnabled();
  });
}

async function finishFailedSave(client: Client, respond: () => void) {
  respond();
  await waitFor(() => expect(button('Save')).toBeEnabled());
  expect(
    client
      .getMutationCache()
      .getAll()
      .filter((m) => m.state.status === 'error'),
  ).toHaveLength(1);
}

type ExitVariant =
  | 'refused'
  | 'pending'
  | 'pending refusal'
  | 'reference only'
  | 'previous success'
  | 'earlier read'
  | 'earlier rename';

async function openExitDraft(variant: ExitVariant | undefined, status: number) {
  const initial = variant === 'reference only' ? drink(seven, eight) : drink(eight);
  const staleName =
    variant === 'earlier rename' ? 'Original' : variant === 'earlier read' ? initial.name : '';
  const page = await duringPreview({
    initial: variant === 'previous success' ? { ...initial, name: 'Original' } : initial,
    status,
    staleName,
  });
  const { user, queryClient } = page;
  expect(warned()).toBe(false);
  if (variant === 'previous success') {
    change(nameField(), 'Spritz');
    mockApiResponse('get', path, initial);
    const saved = holdApiResponse('put', path, initial);
    const first = captureRequest('put', path);
    await user.click(button('Save'));
    expect(await first.body).toMatchObject({ ...expected([8]), name: 'Spritz' });
    change(nameField(), 'Summer');
    saved();
    await screen.findByText('Cocktail updated');
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(nameField()).toHaveValue('Summer');
    expect(first.count()).toBe(1);
    clearToasts();
  }
  expect(queryClient.getQueryData(qk.cocktail(42))).toEqual({
    ...initial,
    name: staleName || initial.name,
  });
  return { ...page, initial };
}

function holdExitSave(variant?: ExitVariant) {
  if (variant === 'pending')
    return holdApiResponse('put', path, { ...drink(eight, seven, nine), name: 'Summer' });
  if (variant === 'pending refusal' || variant === 'refused')
    return holdApiResponse('put', path, { error: 'Recipe refused' }, 400);
  return holdLostResponse();
}

type ExitDraft = Awaited<ReturnType<typeof duringPreview>>['draft'];

async function requestUnits(
  user: ReturnType<typeof openPage>,
  draft: ExitDraft,
  name: string,
  ids: number[],
) {
  expect(draft()).toMatchObject({ name, ingredients: expected(ids).ingredients });
  expect(warned()).toBe(true);
  await user.click(link('Units'));
  expect(button('Stay')).toBeVisible();
  expect(exitState()).toEqual({ ...editing, name });
}

async function waitForRemoval(
  draft: ExitDraft,
  name: string,
  deleted: Bottle,
  kept: Bottle,
  quantity = 2,
) {
  await screen.findByText('Bottle deleted');
  await waitFor(() => {
    // Report an unexpected departure directly instead of timing out on the missing form.
    if (screen.queryByText('Unit list')) return;
    expect(draft()).toMatchObject({ name, ingredients: expected([kept.id], quantity).ingredients });
    expect(box(deleted)).toBeNull();
    expect(box(kept)).toBeChecked();
  });
  if (window.location.pathname === '/admin/units') {
    await screen.findByText('Unit list');
    expect(exitState()).toEqual({ ...editing, name });
  }
}

async function pauseUpdate(user: ReturnType<typeof openPage>, client: Client) {
  onlineManager.setOnline(false);
  await user.click(button('Save'));
  const update = await waitFor(() => {
    const paused = client
      .getMutationCache()
      .getAll()
      .filter((m) => m.state.isPaused);
    expect(paused).toHaveLength(1);
    return paused[0]!;
  });
  expect(update.state.variables).toMatchObject({ id: 42 });
  return update;
}

// Hold only the inverse traversal. Let the browser deliver both the return
// and any subsequent replay, including the popstate hidden from the router.
async function holdRecipeBack() {
  const entry = () => ({ idx: history.state.idx, key: history.state.key, path: location.pathname });
  const origin = entry();
  const delivered: ReturnType<typeof entry>[] = [];
  const observe = () => delivered.push(entry());
  window.addEventListener('popstate', observe, true);
  onTestFinished(() => window.removeEventListener('popstate', observe, true));
  const travel = history.go.bind(history);
  const go = vi.spyOn(history, 'go').mockImplementationOnce(() => {});
  history.back();
  await screen.findByRole('alertdialog');
  await waitFor(() => expect(go.mock.calls).toEqual([[1]]));
  const list = entry();
  expect(list).toMatchObject({ idx: origin.idx - 1, path: '/admin/cocktails' });
  expect(delivered).toEqual([list]);
  return async () => {
    expect(go.mock.calls).toEqual([[1]]);
    expect(delivered).toEqual([list]);
    travel(1);
    await waitFor(() => expect(delivered[1]).toEqual(origin));
    if (go.mock.calls.length > 1) await screen.findByRole('link', { name: 'Edit recipe' });
    return { go, delivered, list, origin };
  };
}

async function submitAfterCreation(variant?: ExitVariant) {
  const initial = drink(eight);
  const page = await duringPreview({ initial, create: true });
  const { user, queryClient, draft } = page;
  const { menus, ...created } = initial;
  const complete = holdApiResponse('post', '/api/cocktails', created, 201);
  const post = captureRequest('post', '/api/cocktails');
  onTestFinished(() => {
    expect(post.count()).toBe(1);
  });
  const respond = holdExitSave(variant);
  const put = captureRequest('put', path);
  const field = nameField();
  change(field, 'Spritz');
  await addCategory(user);
  await user.click(box(eight)!);
  await user.click(button('Save'));
  expect(await post.body).toMatchObject({ ...expected([8]), name: 'Spritz' });
  change(field, 'Summer');
  await user.click(box(seven)!);
  await user.click(box(nine)!);
  expect(location.pathname).toBe('/admin/cocktails/new');
  const restore = await holdRecipeBack();
  complete();
  await screen.findByText('Cocktail created');
  await waitFor(() => expect(button('Save')).toBeEnabled());
  expect(queryClient.getQueryData(qk.cocktail(42))).toEqual({ ...created, menus });
  await user.click(button('Stay'));
  const update = await pauseUpdate(user, queryClient);
  expect(location.pathname).toBe('/admin/cocktails');
  expect([post.count(), put.count()]).toEqual([1, 0]);
  await restore();
  await screen.findByText('Edit Cocktail');
  expect(location.pathname).toBe(editing.location);
  expect(nameField()).toBe(field);
  expect(draft()).toMatchObject({ name: 'Summer', ingredients: expected([8, 7, 9]).ingredients });
  expect(update.state.isPaused).toBe(true);
  expect([post.count(), put.count()]).toEqual([1, 0]);
  await act(async () => onlineManager.setOnline(true));
  expect(await put.body).toMatchObject(expected([8, 7, 9]));
  expect(update.state).toMatchObject({ isPaused: false, status: 'pending' });
  return { ...page, initial, put, respond };
}

async function startExitSave(variant: ExitVariant | undefined, status: number, created: boolean) {
  if (created) return submitAfterCreation(variant);
  const page = await openExitDraft(variant, status);
  const { user } = page;
  const referenceOnly = variant === 'reference only';
  change(nameField(), 'Summer');
  if (!referenceOnly) await user.click(box(seven)!);
  await user.click(box(nine)!);
  const respond = holdExitSave(variant);
  const put = captureRequest('put', path);
  await user.click(button('Save'));
  expect(await put.body).toMatchObject(expected(referenceOnly ? [7, 8, 9] : [8, 7, 9]));
  return { ...page, put, respond };
}

async function requestUnitsBeforeDeletion({
  status = 200,
  extra = false,
  variant,
  created = false,
}: { status?: number; extra?: boolean; variant?: ExitVariant; created?: boolean } = {}) {
  const referenceOnly = variant === 'reference only';
  const { user, queryClient, confirm, release, draft, oldRead, initial, put, respond } =
    await startExitSave(variant, status, created);
  const detail = qk.cocktail(42);
  await confirm();
  if (variant !== 'pending' && variant !== 'pending refusal')
    await finishFailedSave(queryClient, respond);
  await oldRead?.();
  expect(queryClient.getQueryData(detail)).toEqual(initial);
  expect(nameField()).toHaveValue('Summer');
  change(nameField(), 'Spritz');
  await user.click(box(nine)!);
  if (referenceOnly) await user.click(box(seven)!);
  if (extra) change(description(), 'Later');
  await requestUnits(user, draft, 'Spritz', referenceOnly ? [8] : [8, 7]);

  // The DELETE toast can precede the editor render. Measure the exit guard
  // only once the remaining preference is visible in the actual draft.
  const remove = async () => {
    const reads = captureRequest('get', path);
    const deliverStock = holdApiResponse('get', stock, [eight, nine]);
    const stockRead = captureRequest('get', stock);
    if (created) onTestFinished(() => deliverStock());
    else deliverStock();
    release();
    await waitForRemoval(draft, 'Spritz', seven, eight);
    if (referenceOnly) expect(screen.queryByText(notice)).toBeNull();
    else expect(await screen.findByText(notice)).toBeVisible();
    await reads.url;
    if (created) {
      await stockRead.url;
      expect(exitState()).toEqual(editing);
      expect(draft()).toMatchObject({ name: 'Spritz', ingredients: expected([8]).ingredients });
      expect(box(nine)).not.toBeChecked();
      expect(queryClient.isFetching({ queryKey: qk.bottles, exact: true })).toBe(1);
      expect(queryClient.isFetching({ queryKey: detail })).toBe(1);
      expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
      expect(put.count()).toBe(1);
      deliverStock();
    }
    await waitForRemainingStock(queryClient);
    expect(box(seven)).toBeNull();
    expect(box(eight)).toBeChecked();
    expect(box(nine)).not.toBeChecked();
    expect(queryClient.getQueryData(detail)).toEqual(drink(eight));
    expect(queryClient.isFetching({ queryKey: detail })).toBe(1);
    expect(put.count()).toBe(1);
    return reads;
  };
  return { user, queryClient, detail, initial, draft, release, remove, put, respond };
}

function exitState() {
  return {
    stay: !!screen.queryByRole('button', { name: 'Stay' }),
    name: screen.queryByRole<HTMLInputElement>('textbox', { name: /Name/ })?.value,
    warned: warned(),
    units: !!screen.queryByText('Unit list'),
    location: window.location.pathname,
  };
}

const editing = {
  stay: true,
  name: 'Spritz',
  warned: true,
  units: false,
  location: '/admin/cocktails/42',
};
const left = { stay: false, name: undefined, warned: false, units: true, location: '/admin/units' };

it.each<ExitVariant>([
  'pending',
  'pending refusal',
  'reference only',
  'previous success',
  'earlier read',
  'earlier rename',
])('protects the pending exit on removal (%s)', (variant) => checkPendingExit(variant));

it.each<ExitVariant>(['pending', 'pending refusal'])(
  'protects a PUT validated before creation route replacement (%s)',
  (variant) => checkPendingExit(variant, true),
);

async function checkPendingExit(variant: ExitVariant, created = false) {
  const { user, detail, queryClient, put, remove, draft, respond } =
    await requestUnitsBeforeDeletion({ variant, created });
  const fresh = { ...drink(eight, nine), name: 'Summer' };
  const deliver = holdApiResponse(
    'get',
    path,
    variant === 'pending refusal' ? drink(eight) : fresh,
  );
  try {
    const reads = await remove();
    expect(exitState()).toEqual(editing);
    expect(reads.count()).toBe(1);
    if (variant === 'pending' || variant === 'pending refusal')
      expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
    if (variant === 'pending refusal') {
      respond();
      await screen.findByText('Recipe refused');
      await screen.findByText('Unit list');
      expect(exitState()).toEqual(left);
      expect(put.count()).toBe(1);
      return;
    }
    await user.click(button('Stay'));
    expect(exitState()).toEqual({ ...editing, stay: false });
    const checkDraft = () => {
      expect(exitState()).toEqual({ ...editing, stay: false });
      expect(queryClient.getQueryData(detail)).toEqual(fresh);
      expect(draft()).toMatchObject({ name: 'Spritz', ingredients: expected([8]).ingredients });
      expect(box(nine)).not.toBeChecked();
      expect(Boolean(screen.queryByText(notice))).toBe(variant !== 'reference only');
      expect(put.count()).toBe(1);
    };
    await renderDetail(deliver, fresh);
    checkDraft();
    if (variant === 'pending') {
      expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
      await finishDelayedSave(respond);
      checkDraft();
    }
    await retrySave(user, put)(drink(eight), [8]);
  } finally {
    respond();
    deliver();
  }
}

it.each([
  { choice: 'Stay', extra: false, early: false },
  { choice: 'Leave', extra: false, early: false },
  { choice: 'Stay', extra: true, early: false },
  { choice: 'Stay', extra: false, early: true },
])(
  'keeps the exit choice after a lost PUT then a draft-only removal ($choice, extra $extra, early $early)',
  async ({ choice, extra, early }) => {
    const { user, queryClient, detail, initial, draft, remove, put } =
      await requestUnitsBeforeDeletion({ extra });
    if (early) await user.click(button('Stay'));
    const fresh = { ...drink(eight, nine), name: 'Summer' };
    const deliver = holdApiResponse('get', path, fresh);
    try {
      const reads = await remove();
      expect(exitState()).toEqual({ ...editing, stay: !early });
      if (!early) await user.click(button(choice));
      if (choice === 'Leave') {
        await screen.findByText('Unit list');
        expect(exitState()).toEqual(left);
        expect(put.count()).toBe(1);
        return;
      }
      expect(exitState()).toEqual({ ...editing, stay: false });
      await renderDetail(deliver, fresh);
      expect(queryClient.getQueryData(detail)).toEqual(fresh);
      expect(reads.count()).toBe(1);
      expect.soft(exitState()).toEqual({ ...editing, stay: false });
      expect
        .soft(draft())
        .toMatchObject({ name: 'Spritz', ingredients: expected([8]).ingredients });
      expect(box(seven)).toBeNull();
      expect(box(eight)).toBeChecked();
      expect.soft(box(nine)).not.toBeChecked();
      expect(screen.getByText(notice)).toBeVisible();
      expect(put.count()).toBe(1);
      await retrySave(user, put)({ ...initial, description: extra ? 'Later' : null }, [8]);
    } finally {
      deliver();
    }
  },
);

it('keeps the exit question if a prior GET matches the draft during the next PUT', async () => {
  const { user, queryClient, draft, confirm, release, confirmSecond, secondRelease } =
    await duringPreview({ twice: true });
  const detail = qk.cocktail(42);
  change(nameField(), 'Summer');
  await user.click(box(eight)!);
  await user.click(box(nine)!);
  const lose = holdLostResponse();
  const first = captureRequest('put', path);
  await user.click(button('Save'));
  expect(await first.body).toMatchObject(expected([7, 9]));
  await confirm();
  const summer = { ...drink(nine), name: 'Summer' };
  const earlier = holdApiResponse('get', path, summer);
  const reads = captureRequest('get', path);
  mockApiResponse('get', stock, [eight, nine]);
  release();
  await screen.findByText(notice);
  await reads.url;
  await waitForRemainingStock(queryClient);
  expect(queryClient.getQueryData(detail)).toEqual(drink(eight));
  await finishFailedSave(queryClient, lose);
  change(nameField(), 'Winter');
  await user.click(box(eight)!);
  const winter = { ...drink(nine, eight), name: 'Winter' };
  const saved = holdApiResponse('put', path, winter);
  const second = captureRequest('put', path);
  await user.click(button('Save'));
  expect(await second.body).toMatchObject({ ...expected([9, 8]), name: 'Winter' });
  await renderDetail(earlier, summer);
  expect(queryClient.getQueryData(detail)).toEqual(summer);
  expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
  expect(draft()).toMatchObject({ name: 'Winter', ingredients: expected([9, 8]).ingredients });
  await confirmSecond();
  change(nameField(), 'Summer');
  await requestUnits(user, draft, 'Summer', [9, 8]);
  const fresh = { ...drink(nine), name: 'Winter' };
  const deliver = holdApiResponse('get', path, fresh);
  expect(reads.count()).toBe(1);
  const later = captureRequest('get', path);
  mockApiResponse('get', stock, [nine]);
  clearToasts();
  try {
    secondRelease();
    await waitForRemoval(draft, 'Summer', eight, nine);
    expect(exitState()).toEqual({ ...editing, name: 'Summer' });
    await later.url;
    expect(queryClient.getQueryData(detail)).toEqual(summer);
    expect(queryClient.isFetching({ queryKey: detail })).toBe(1);
    expect(screen.getByText(notice)).toBeVisible();
    expect([first.count(), second.count(), later.count()]).toEqual([1, 1, 1]);
    await user.click(button('Stay'));
    const staying = { ...editing, name: 'Summer', stay: false };
    expect(exitState()).toEqual(staying);
    await renderDetail(deliver, fresh);
    expect(exitState()).toEqual(staying);
    expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
    await finishDelayedSave(saved);
    expect(exitState()).toEqual(staying);
    expect(draft()).toMatchObject({ name: 'Summer', ingredients: expected([9]).ingredients });
    expect(box(seven)).toBeNull();
    expect(box(eight)).toBeNull();
    expect(box(nine)).toBeChecked();
    expect(queryClient.getQueryData(detail)).toEqual(fresh);
    await retrySave(user, second)(summer, [9]);
  } finally {
    saved();
    deliver();
  }
});

async function pauseBeforeExit(removed = true) {
  const page = await duringPreview({ initial: drink(eight), status: removed ? 200 : 409 });
  const { user, queryClient, confirm, draft } = page;
  const post = captureRequest('post', '/api/cocktails');
  await confirm();
  change(nameField(), 'Summer');
  await user.click(box(seven)!);
  await user.click(box(nine)!);
  const fresh = { ...drink(...(removed ? [eight, nine] : [eight, seven, nine])), name: 'Summer' };
  const resume = holdApiResponse('put', path, fresh);
  const put = captureRequest('put', path);
  const update = await pauseUpdate(user, queryClient);
  expect(put.count()).toBe(0);
  change(nameField(), 'Spritz');
  await user.click(box(nine)!);
  expect(draft()).toMatchObject({ name: 'Spritz', ingredients: expected([8, 7]).ingredients });
  mockApiResponse('get', stock, removed ? [eight, nine] : bottles);
  mockApiResponse('get', path, drink(eight));
  const reads = captureRequest('get', path);
  const checkPaused = () => {
    expect(update.state.isPaused).toBe(true);
    expect([put.count(), reads.count(), post.count()]).toEqual([0, 0, 0]);
  };
  return { ...page, update, resume, put, post, fresh, checkPaused };
}

it.each(['Stay', 'Leave'])(
  'protects the pending exit while the valid PUT is paused (%s)',
  async (choice) => {
    const { user, queryClient, release, draft, update, resume, put, fresh, checkPaused } =
      await pauseBeforeExit();
    await requestUnits(user, draft, 'Spritz', [8, 7]);
    const checkDestination = () => {
      expect(exitState()).toEqual(choice === 'Leave' ? left : { ...editing, stay: false });
      if (choice === 'Leave') return;
      expect(draft()).toMatchObject({ name: 'Spritz', ingredients: expected([8]).ingredients });
      expect(box(seven)).toBeNull();
      expect(box(eight)).toBeChecked();
      expect(box(nine)).not.toBeChecked();
      expect(screen.getByText(notice)).toBeVisible();
    };
    try {
      release();
      await waitForRemoval(draft, 'Spritz', seven, eight);
      expect(exitState()).toEqual(editing);
      expect(screen.getByText(notice)).toBeVisible();
      expect(queryClient.getQueryData(qk.cocktail(42))).toEqual(drink(eight));
      checkPaused();
      await user.click(button(choice));
      if (choice === 'Leave') await screen.findByText('Unit list');
      checkDestination();
      checkPaused();
      await act(async () => onlineManager.setOnline(true));
      expect(await put.body).toMatchObject(expected([8, 9]));
      expect(update.state).toMatchObject({ isPaused: false, status: 'pending' });
      checkDestination();
      if (choice === 'Stay') expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
      mockApiResponse('get', path, fresh);
      const replacement = captureRequest('get', path);
      if (choice === 'Stay') await renderDetail(resume, fresh);
      else resume();
      await waitFor(() => expect(queryClient.isMutating()).toBe(0));
      expect(update.state.status).toBe('success');
      expect(put.count()).toBe(1);
      checkDestination();
      if (choice === 'Leave') return;
      expect(replacement.count()).toBe(1);
      await waitFor(() => expect(queryClient.getQueryData(qk.cocktail(42))).toEqual(fresh));
      await retrySave(user, put)(drink(eight), [8]);
    } finally {
      resume();
      await act(async () => onlineManager.setOnline(true));
    }
  },
);

it.each(['refused', 'removed', 'removed then typed', 'quantity cleared before Back'])(
  'replays an accepted Back unless the user edits again (%s)',
  async (mode) => {
    const removed = mode !== 'refused';
    const typed = mode === 'removed then typed';
    const { user, queryClient, release, draft, update, resume, put, post, fresh, checkPaused } =
      await pauseBeforeExit(removed);
    const field = nameField();
    const quantity = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Qty' });
    const cleared = mode === 'quantity cleared before Back';
    try {
      if (cleared) {
        await user.clear(quantity);
        expect(quantity.value).toBe('');
        expect(quantity.valueAsNumber).toBeNaN();
        expect(draft()).toMatchObject({
          name: 'Spritz',
          ingredients: expected([8, 7], Number.NaN).ingredients,
        });
      }
      const restore = await holdRecipeBack();
      await user.click(button('Leave'));
      expect(screen.queryByRole('alertdialog')).toBeNull();
      checkPaused();
      release();
      if (removed) {
        await waitForRemoval(draft, 'Spritz', seven, eight, cleared ? Number.NaN : 2);
        if (cleared) expect(screen.getByRole('spinbutton', { name: 'Qty' })).toHaveValue(null);
        expect(screen.getByText(notice)).toBeVisible();
        expect(box(nine)).not.toBeChecked();
      } else {
        await screen.findByText('Old refusal');
        expect(screen.queryByText(notice)).toBeNull();
        expect(box(seven)).toBeChecked();
      }
      expect(queryClient.getQueryData(qk.cocktail(42))).toEqual(drink(eight));
      expect(field).toHaveValue('Spritz');
      if (typed) await user.type(field, 'X');
      checkPaused();
      const { go, delivered, list, origin } = await restore();
      const checkRoute = () => {
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect
          .soft({
            path: location.pathname,
            connected: field.isConnected,
            list: !!screen.queryByRole('link', { name: 'Edit recipe' }),
          })
          .toEqual({ path: typed ? origin.path : list.path, connected: typed, list: !typed });
        if (typed) {
          expect(nameField()).toHaveValue('SpritzX');
          expect(draft()).toMatchObject({
            name: 'SpritzX',
            ingredients: expected([8]).ingredients,
          });
        }
      };
      expect.soft(delivered).toEqual(typed ? [list, origin] : [list, origin, list]);
      expect.soft(go.mock.calls).toEqual(typed ? [[1]] : [[1], [-1]]);
      checkRoute();
      checkPaused();
      await act(async () => onlineManager.setOnline(true));
      expect(await put.body).toMatchObject(expected(removed ? [8, 9] : [8, 7, 9]));
      expect(update.state).toMatchObject({ status: 'pending', isPaused: false });
      checkRoute();
      mockApiResponse('get', path, fresh);
      resume();
      await waitFor(() => expect(update.state.status).toBe('success'));
      if (typed) await waitFor(() => expect(button('Save')).toBeEnabled());
      expect([put.count(), post.count()]).toEqual([1, 0]);
      checkRoute();
    } finally {
      resume();
      await act(async () => onlineManager.setOnline(true));
    }
  },
);

it('keeps the exit question after a 400 when an earlier read contradicts the initial name', async () => {
  const { user, queryClient, confirm, release, draft, oldRead, initial } = await openExitDraft(
    'earlier rename',
    200,
  );
  const detail = qk.cocktail(42);
  expect(nameField()).toHaveValue('Original');
  await confirm();
  change(nameField(), 'Summer');
  await user.click(box(seven)!);
  await user.click(box(nine)!);
  const refuse = holdExitSave('pending refusal');
  const put = captureRequest('put', path);
  await user.click(button('Save'));
  expect(await put.body).toMatchObject(expected([8, 7, 9]));
  await oldRead!();
  expect(queryClient.getQueryData(detail)).toEqual(initial);
  expect(nameField()).toHaveValue('Summer');
  expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
  change(nameField(), 'Original');
  await user.click(box(nine)!);
  await requestUnits(user, draft, 'Original', [8, 7]);
  const deliver = holdApiResponse('get', path, initial);
  const reads = captureRequest('get', path);
  mockApiResponse('get', stock, [eight, nine]);
  const checkDraft = (stay = true) => {
    expect(exitState()).toEqual({ ...editing, name: 'Original', stay });
    expect(draft()).toMatchObject({ name: 'Original', ingredients: expected([8]).ingredients });
    expect(box(seven)).toBeNull();
    expect(box(eight)).toBeChecked();
    expect(box(nine)).not.toBeChecked();
    expect(screen.getByText(notice)).toBeVisible();
    expect(queryClient.getQueryData(detail)).toEqual(initial);
    expect([put.count(), reads.count()]).toEqual([1, 1]);
  };
  try {
    release();
    await waitForRemoval(draft, 'Original', seven, eight);
    await reads.url;
    await waitForRemainingStock(queryClient);
    const pending = pendingDetail(queryClient);
    checkDraft();
    refuse();
    await screen.findByText('Recipe refused');
    await waitFor(() => {
      if (window.location.pathname === editing.location) expect(button('Save')).toBeEnabled();
      else expect(screen.getByText('Unit list')).toBeVisible();
    });
    checkDraft();
    expect(queryClient.isFetching({ queryKey: detail })).toBe(1);
    await act(async () => {
      deliver();
      await expect(pending).resolves.toEqual(initial);
    });
    checkDraft();
    await user.click(button('Stay'));
    checkDraft(false);
    await retrySave(user, put)({ ...initial, name: 'Original' }, [8]);
  } finally {
    refuse();
    deliver();
  }
});

it('clears the draft-only removal warning when a fresh GET confirms the original recipe', async () => {
  const { user, detail, queryClient, initial, remove, put } = await requestUnitsBeforeDeletion();
  await user.click(button('Stay'));
  const deliver = holdApiResponse('get', path, initial);
  const reads = await remove();
  const pending = pendingDetail(queryClient);
  expect(exitState()).toEqual({ ...editing, stay: false });
  await act(async () => {
    deliver();
    await expect(pending).resolves.toEqual(initial);
  });
  expect(reads.count()).toBe(1);
  expect(queryClient.getQueryData(detail)).toEqual(initial);
  await waitFor(() => expect(warned()).toBe(false));
  // The earlier click must no longer suppress ordinary detail updates.
  const later = { ...initial, name: 'Evening' };
  mockApiResponse('get', path, later);
  const laterReads = captureRequest('get', path);
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: detail });
  });
  await screen.findByDisplayValue('Evening');
  expect(queryClient.getQueryData(detail)).toEqual(later);
  expect(warned()).toBe(false);
  await user.click(link('Units'));
  await screen.findByText('Unit list');
  expect(exitState()).toEqual(left);
  expect([laterReads.count(), put.count()]).toEqual([1, 1]);
});

it('keeps the exit choice and the draft-only preference when DELETE is refused', async () => {
  const { user, detail, queryClient, initial, draft, release, put } =
    await requestUnitsBeforeDeletion({ status: 409 });
  const reads = captureRequest('get', path);
  release();
  await screen.findByText('Old refusal');
  expect(exitState()).toEqual(editing);
  await user.click(button('Stay'));
  expect(draft()).toMatchObject({ name: 'Spritz', ingredients: expected([8, 7]).ingredients });
  expect(queryClient.getQueryData(detail)).toEqual(initial);
  expect(box(seven)).toBeChecked();
  expect(screen.queryByText(notice)).toBeNull();
  expect([reads.count(), put.count()]).toEqual([0, 1]);
});

it('resumes the exit when a draft-only removal restores known values after a 400', async () => {
  const { initial, release, put } = await requestUnitsBeforeDeletion({ variant: 'refused' });
  const deliver = holdApiResponse('get', path, initial);
  mockApiResponse('get', stock, [eight, nine]);
  try {
    release();
    await screen.findByText('Unit list');
    expect(exitState()).toEqual(left);
    expect(put.count()).toBe(1);
  } finally {
    deliver();
  }
});

it('clears the exit warning on an ordinary return to the original recipe', async () => {
  const { user } = await duringPreview({ initial: drink(eight) });
  const put = captureRequest('put', path);
  change(nameField(), 'Summer');
  await user.click(box(seven)!);
  expect(warned()).toBe(true);
  change(nameField(), 'Spritz');
  await user.click(box(seven)!);
  expect(warned()).toBe(false);
  await user.click(link('Units'));
  await screen.findByText('Unit list');
  expect(exitState()).toEqual(left);
  expect(put.count()).toBe(0);
});

it('resumes the pending exit on an actual recipe save', async () => {
  const { user } = await duringPreview({ initial: drink(eight) });
  const saved = { ...drink(eight), name: 'Summer' };
  mockApiResponse('get', path, saved);
  const respond = holdApiResponse('put', path, saved);
  const put = captureRequest('put', path);
  change(nameField(), 'Summer');
  await user.click(button('Save'));
  expect(await put.body).toMatchObject(expected([8]));
  await user.click(link('Units'));
  expect(button('Stay')).toBeVisible();
  respond();
  await screen.findByText('Unit list');
  expect(exitState()).toEqual(left);
  expect(put.count()).toBe(1);
});

async function saveBeforeDeletion(
  outcome: 'success' | 'refused' | 'lost' = 'success',
  {
    submittedNote = null,
    twice = false,
    failEarly = false,
  }: { submittedNote?: string | null; twice?: boolean; failEarly?: boolean } = {},
) {
  const { user, queryClient, confirm, release, draft, confirmSecond, finishSecond } =
    await duringPreview({ twice });
  const detail = qk.cocktail(42);
  const checkDraft = (name: string, ids: number[]) => {
    expect.soft(nameField()).toHaveValue(name);
    expect.soft(draft()).toMatchObject({ name, ingredients: expected(ids).ingredients });
    expect(box(seven)).toBeNull();
    expect(box(eight)).toBeChecked();
    expect.soft(box(nine)).toHaveProperty('checked', ids.includes(9));
    expect(screen.getByText(notice).closest('[role="status"]')).toBeVisible();
  };
  expect(queryClient.getQueryData(detail)).toEqual(drink(seven, eight));
  expect(draft()).toMatchObject({ name: 'Spritz', ingredients: expected([7, 8]).ingredients });
  expect(warned()).toBe(false);
  change(nameField(), 'Summer');
  expect(notes()).toHaveValue('');
  if (submittedNote) change(notes(), submittedNote);
  await user.click(box(nine)!);
  const saved = { ...drink(seven, eight, nine), name: 'Summer' };
  const respond =
    outcome === 'lost'
      ? holdLostResponse()
      : outcome === 'refused'
        ? holdApiResponse('put', path, { error: 'Recipe refused' }, 400)
        : holdApiResponse('put', path, saved);
  const put = captureRequest('put', path);
  await user.click(button('Save'));
  expect(await put.body).toMatchObject({ ...expected([7, 8, 9]), notes: submittedNote });

  // A lost response can precede or follow the deletion of a preference
  // from the recipe the server just saved.
  await confirm();
  const fail = async () => {
    await finishFailedSave(queryClient, respond);
    expect(put.count()).toBe(1);
  };
  if (failEarly) await fail();
  const fresh =
    outcome === 'refused'
      ? {
          ...drink(eight),
          ...elsewhere,
          notes: 'Updated notes',
          instructions: submittedNote
            ? [{ id: 1, stepNumber: 1, cocktailId: 42, text: 'Chill' }]
            : [],
        }
      : { ...drink(eight, nine), name: 'Summer' };
  const deliver = holdApiResponse('get', path, fresh);
  const reads = captureRequest('get', path);
  mockApiResponse('get', stock, [eight, nine]);
  const stockReads = captureRequest('get', stock);
  release();
  await screen.findByText('Bottle deleted');
  await reads.url;
  await waitForRemainingStock(queryClient);
  expect(stockReads.count()).toBe(1);
  expect(queryClient.getQueryData(detail)).toEqual(drink(eight));
  checkDraft('Summer', [8, 9]);
  const saveButton = () => screen.getByRole('button', { name: /Save/ });
  if (failEarly) expect(saveButton()).toBeEnabled();
  else expect(saveButton()).toBeDisabled();
  expect(warned()).toBe(true);
  expect(put.count()).toBe(1);

  const refresh = async (pending = true) => {
    await renderDetail(deliver, fresh);
    expect(queryClient.getQueryData(detail)).toEqual(fresh);
    expect(reads.count()).toBe(1);
    expect.soft(saveButton().hasAttribute('disabled')).toBe(pending);
    expect(put.count()).toBe(1);
  };
  return {
    user,
    queryClient,
    detail,
    fresh,
    respond,
    refresh,
    checkDraft,
    put,
    saveAgain: retrySave(user, put),
    reads,
    fail,
    draft,
    deliver,
    confirmSecond,
    finishSecond,
  };
}

it.each([
  { edit: 'name', name: 'Spritz', ids: [8, 9] },
  { edit: 'name and preferences', name: 'Spritz', ids: [8] },
  { edit: 'none', name: 'Summer', ids: [8, 9] },
])(
  'handles the deletion GET before the PUT response (later edits: $edit)',
  async ({ name, ids }) => {
    const { user, queryClient, detail, fresh, respond, refresh, checkDraft, put, saveAgain } =
      await saveBeforeDeletion();
    const edited = name !== 'Summer';
    if (edited) change(nameField(), name);
    if (!ids.includes(9)) await user.click(box(nine)!);
    checkDraft(name, ids);
    await refresh();
    checkDraft(name, ids);
    if (edited) expect.soft(warned()).toBe(true);
    respond();
    await screen.findByText('Cocktail updated');
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(queryClient.getQueryData(detail)).toEqual(fresh);
    expect(put.count()).toBe(1);
    expect.soft(warned()).toBe(edited);
    if (!edited) {
      await user.click(await screen.findByRole('link', { name: 'Edit recipe' }));
      await screen.findByDisplayValue('Summer');
      expect(warned()).toBe(false);
      expect(box(seven)).toBeNull();
      expect(box(eight)).toBeChecked();
      expect(box(nine)).toBeChecked();
      expect(put.count()).toBe(1);
      return;
    }
    expect(screen.queryByRole('link', { name: 'Edit recipe' })).toBeNull();
    checkDraft(name, ids);
    await saveAgain(ids.includes(9) ? drink(eight, nine) : drink(eight), ids);
  },
);

it('applies the deletion GET after a refused PUT and allows an explicit retry', async () => {
  const { user, respond, refresh, checkDraft, fresh, saveAgain } =
    await saveBeforeDeletion('refused');
  await refresh();
  change(description(), 'Later');
  respond();
  await screen.findByText('Recipe refused');
  await screen.findByText('Updated notes');
  expect(notes()).toHaveValue('');
  await resumeDraft(user);
  expect(notes()).toHaveValue('Updated notes');
  checkDraft('Summer', [8, 9]);
  expect(description()).toHaveValue('Later');
  expect(warned()).toBe(true);
  const next = { ...drink(eight, nine), name: 'Summer', description: 'Later', notes: fresh.notes };
  await saveAgain(next, [8, 9]);
});

it.each([
  ['GET', 'edit', 'error'],
  ['edit', 'GET', 'error'],
  ['edit', 'error', 'GET'],
  ['error', 'edit', 'GET'],
])('keeps restored fields after a lost PUT response (%s, %s, %s)', async (...order) => {
  const { user, queryClient, detail, fresh, refresh, fail, checkDraft, saveAgain } =
    await saveBeforeDeletion('lost');
  let edited = false;
  let pending = true;
  let received = false;
  for (const action of order) {
    if (action === 'GET') {
      await refresh(pending);
      received = true;
    } else if (action === 'error') {
      await fail();
      pending = false;
    } else {
      change(nameField(), 'Spritz');
      await user.click(box(nine)!);
      edited = true;
    }
    if (edited) {
      checkDraft('Spritz', [8]);
      expect.soft(box(nine)).toHaveFocus();
      if (received) expect.soft(warned()).toBe(true);
    }
  }
  expect(queryClient.getQueryData(detail)).toEqual(fresh);
  await saveAgain(drink(eight), [8]);
});

it.each([true, false])(
  'keeps an explicit note clear on a refused PUT (GET first: %s)',
  async (readFirst) => {
    const { queryClient, detail, fresh, refresh, fail, checkDraft, saveAgain, draft, user } =
      await saveBeforeDeletion('refused', { submittedNote: 'Submitted note' });
    if (readFirst) await refresh();
    await user.clear(notes());
    expect(notes()).toHaveValue('');
    await fail();
    if (!readFirst) await refresh(false);
    expect(queryClient.getQueryData(detail)).toEqual(fresh);
    expect(fresh.notes).toBe('Updated notes');
    expect.soft(notes()).toHaveValue('');
    expect.soft(draft()).toMatchObject({ notes: '' });
    expect(notes()).toHaveFocus();
    await resumeDraft(user, 'Keep mine');
    expect(notes()).toHaveValue('');
    expect(screen.getByRole('textbox', { name: 'Step 1' })).toHaveValue('Chill');
    checkDraft('Summer', [8, 9]);
    expect(warned()).toBe(true);
    await saveAgain(
      { ...drink(eight, nine), name: 'Summer', instructions: fresh.instructions },
      [8, 9],
    );
  },
);

it('keeps a removed row and a new step while accepting an untouched note after refusal', async () => {
  const { user, refresh, fail, draft, saveAgain, queryClient, detail, fresh } =
    await saveBeforeDeletion('refused');
  await user.click(within(box(nine)!.closest('li')!).getByRole('button', { name: 'Delete' }));
  await user.click(button('Add Step'));
  const step = screen.getByRole('textbox', { name: 'Step 2' });
  await user.type(step, 'Stir');
  await fail();
  await refresh(false);
  await screen.findByText('Updated notes');
  expect(queryClient.getQueryData(detail)).toEqual(fresh);
  expect.soft(step).toHaveFocus();
  await resumeDraft(user);
  expect.soft(draft()).toMatchObject({
    name: 'Summer',
    ingredients: [],
    instructions: [{ text: '' }, { text: 'Stir' }],
    notes: fresh.notes,
  });
  expect(warned()).toBe(true);
  expect(screen.getByText(notice)).toBeVisible();
  await saveAgain({
    ...fresh,
    name: 'Summer',
    ingredients: [],
    instructions: [{ id: 1, stepNumber: 1, cocktailId: 42, text: 'Stir' }],
  });
});

it('leaves a lost PUT clean when the deletion GET confirms the unchanged draft', async () => {
  const { refresh, fail, checkDraft, put } = await saveBeforeDeletion('lost');
  await fail();
  await refresh(false);
  checkDraft('Summer', [8, 9]);
  expect(warned()).toBe(false);
  expect(put.count()).toBe(1);
});

it('discards the delayed deletion GET when a voluntary retry succeeds first', async () => {
  const { fail, user, saveAgain, queryClient, detail, deliver } = await saveBeforeDeletion('lost');
  await fail();
  const pending = pendingDetail(queryClient);
  change(nameField(), 'Winter');
  await user.click(box(nine)!);
  const next = { ...drink(eight), name: 'Winter' };
  await saveAgain(next, [8]);
  deliver();
  await expect(pending).rejects.toThrow('CancelledError');
  await user.click(link('Edit recipe'));
  await screen.findByDisplayValue('Winter');
  expect(queryClient.getQueryData(detail)).toEqual(next);
  expect(box(seven)).toBeNull();
  expect(box(eight)).toBeChecked();
  expect(box(nine)).not.toBeChecked();
  expect(warned()).toBe(false);
});

it('keeps edits made after a late DELETE when the PUT response was already lost', async () => {
  const { user, refresh, checkDraft, saveAgain } = await saveBeforeDeletion('lost', {
    failEarly: true,
  });
  change(nameField(), 'Spritz');
  await user.click(box(nine)!);
  checkDraft('Spritz', [8]);
  expect(box(nine)).toHaveFocus();
  await refresh(false);
  checkDraft('Spritz', [8]);
  expect.soft(box(nine)).toHaveFocus();
  expect.soft(warned()).toBe(true);
  await saveAgain(drink(eight), [8]);
});

it('keeps restored fields when a second PUT is refused before the delayed deletion GET', async () => {
  const { fail, user, refresh, checkDraft, put, saveAgain } = await saveBeforeDeletion('lost');
  await fail();
  change(nameField(), 'Spritz');
  await user.click(box(nine)!);
  expect(put.count()).toBe(1);
  mockApiError('put', path, 400, 'Retry refused');
  const retry = captureRequest('put', path);
  await user.click(button('Save'));
  expect(await retry.body).toMatchObject({ ...expected([8]), name: 'Spritz' });
  await screen.findByText('Retry refused');
  await refresh(false);
  checkDraft('Spritz', [8]);
  expect.soft(warned()).toBe(true);
  expect(retry.count()).toBe(1);
  await saveAgain(drink(eight), [8]);
});

async function replaceReadAfterSecondRemoval(
  queryClient: Client,
  finishSecond: () => Promise<void>,
  deliver: () => void,
  fresh: typeof recipe,
) {
  const first = pendingDetail(queryClient);
  mockApiResponse('get', stock, [nine]);
  mockApiResponse('get', path, fresh);
  const replacements = captureRequest('get', path);
  const observed = vi.spyOn(cocktails, 'useCocktail');
  await finishSecond();
  deliver();
  await expect(first).rejects.toThrow('CancelledError');
  await waitFor(() => expect(observed.mock.results.at(-1)?.value.data).toEqual(fresh));
  expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: [nine] });
  return replacements;
}

it('keeps restored fields on a lost retry after a refused PUT and two removals', async () => {
  const { user, queryClient, confirm, release, draft, confirmSecond, finishSecond } =
    await duringPreview({ twice: true });
  const detail = qk.cocktail(42);
  change(description(), 'Later');
  await confirm();
  const refuse = holdApiResponse('put', path, { error: 'Unknown preference' }, 400);
  const put = captureRequest('put', path);
  await user.click(button('Save'));
  expect(await put.body).toMatchObject({
    ...expected([7, 8]),
    name: 'Spritz',
    description: 'Later',
  });
  const deliver = holdApiResponse('get', path, drink(eight));
  const reads = captureRequest('get', path);
  mockApiResponse('get', stock, [eight, nine]);
  await act(async () => {
    release();
    await reads.url;
  });
  await screen.findByText(notice);
  await waitForRemainingStock(queryClient);
  expect(queryClient.getQueryData(detail)).toEqual(drink(eight));
  expect(draft()).toMatchObject({
    name: 'Spritz',
    ingredients: expected([8]).ingredients,
    description: 'Later',
  });
  refuse();
  await screen.findByText('Unknown preference');
  await waitFor(() => expect(button('Save')).toBeEnabled());
  change(nameField(), 'Summer');
  await user.click(box(nine)!);
  expect(put.count()).toBe(1);
  const lose = holdLostResponse();
  const retry = captureRequest('put', path);
  await user.click(button('Save'));
  expect(await retry.body).toMatchObject({ ...expected([8, 9]), description: 'Later' });
  await confirmSecond();
  const fresh = {
    ...drink(nine),
    ...elsewhere,
    name: 'Summer',
    description: 'Later',
    notes: 'Read after retry',
  };
  expect(reads.count()).toBe(1);
  const replacements = await replaceReadAfterSecondRemoval(
    queryClient,
    finishSecond,
    deliver,
    fresh,
  );
  expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
  expect(draft()).toMatchObject({ ...expected([9]), description: 'Later' });
  change(nameField(), 'Spritz');
  await user.click(box(nine)!);
  const restored = { ...expected([]), name: 'Spritz', description: 'Later' };
  expect(draft()).toMatchObject(restored);
  lose();
  await waitFor(() => expect(button('Save')).toBeEnabled());
  expect(queryClient.getQueryData(detail)).toEqual(fresh);
  expect.soft(box(nine)).toHaveFocus();
  expect(draft()).toMatchObject({ ...restored, notes: '' });
  await resumeDraft(user, 'Keep mine');
  expect.soft(draft()).toMatchObject({ ...restored, notes: fresh.notes });
  expect.soft(notes()).toHaveValue(fresh.notes);
  expect.soft(nameField()).toHaveValue('Spritz');
  expect(description()).toHaveValue('Later');
  expect(box(seven)).toBeNull();
  expect(box(eight)).toBeNull();
  expect.soft(box(nine)).not.toBeChecked();
  expect(screen.getByText(notice)).toBeVisible();
  expect.soft(warned()).toBe(true);
  expect([put.count(), retry.count(), replacements.count()]).toEqual([1, 1, 1]);
  await retrySave(user, retry)({ ...drink(), description: 'Later', notes: fresh.notes }, []);
});

it.each([false, true])(
  'keeps both removals when another deletion supersedes the read after a lost PUT (retry refused: %s)',
  async (retrying) => {
    const {
      user,
      fail,
      confirmSecond,
      finishSecond,
      deliver,
      draft,
      queryClient,
      detail,
      put,
      reads,
    } = await saveBeforeDeletion('lost', { twice: true });
    await fail();
    change(nameField(), 'Spritz');
    await user.click(box(nine)!);
    await confirmSecond();
    expect(put.count()).toBe(1);
    const refuse = holdApiResponse('put', path, { error: 'Unknown preference' }, 400);
    const retry = captureRequest('put', path);
    if (retrying) {
      await user.click(button('Save'));
      expect(await retry.body).toMatchObject({ ...expected([8]), name: 'Spritz' });
    }
    expect(reads.count()).toBe(1);
    const fresh = { ...drink(nine), name: 'Summer' };
    const replacements = await replaceReadAfterSecondRemoval(
      queryClient,
      finishSecond,
      deliver,
      fresh,
    );
    if (retrying) {
      expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
      expect(draft()).toMatchObject({ name: 'Spritz', ingredients: expected([]).ingredients });
    }
    refuse();
    if (retrying) {
      await screen.findByText('Unknown preference');
      await waitFor(() => expect(button('Save')).toBeEnabled());
    }
    expect(queryClient.getQueryData(detail)).toEqual(fresh);
    expect(box(seven)).toBeNull();
    expect(box(eight)).toBeNull();
    expect.soft(box(nine)).not.toBeChecked();
    expect.soft(nameField()).toHaveValue('Spritz');
    expect.soft(draft()).toMatchObject({ name: 'Spritz', ingredients: expected([]).ingredients });
    expect(screen.getByText(notice)).toBeVisible();
    expect.soft(warned()).toBe(true);
    expect([put.count(), retry.count()]).toEqual([1, retrying ? 1 : 0]);
    expect(replacements.count()).toBe(1);
    await retrySave(user, retrying ? retry : put)(drink(), []);
  },
);

it.each(['A', 'B'])(
  'keeps an explicit new match in %s after an already dispatched PUT returns the old id',
  async (login) => {
    const { user, confirm, finish } = await duringPreview();
    if (login === 'A') await confirm();
    change(nameField(), 'Summer');
    const resume = holdApiResponse('put', path, { ...drink(seven, eight), name: 'Summer' });
    const put = captureRequest('put', path);
    await user.click(button('Save'));
    expect(await put.body).toMatchObject(expected([7, 8]));
    if (login === 'B') {
      localStorage.setItem('token', 'replacement');
      await confirm(login);
    }
    mockApiResponse('get', path, drink(eight));
    const read = captureRequest('get', stock);
    await finish();
    expect(read.count()).toBe(1);
    expect(box(seven)).not.toBeChecked();
    await user.click(box(seven)!);
    resume();
    await screen.findByText('Cocktail updated');
    expect(put.count()).toBe(1);
    expect.soft(warned()).toBe(true);
    expect(box(seven)).toBeChecked();
    await user.click(box(seven)!);
    expect(warned()).toBe(false);
  },
);

it.each([
  { initial: [eight], add: true, fresh: true, ids: [8, 9] },
  { initial: [eight], add: false, fresh: false, ids: [8] },
  { initial: [seven, eight], add: false, fresh: false, ids: [8] },
  { initial: [seven, eight], add: true, fresh: false, ids: [8, 9] },
])(
  'delivers a new session deletion to the original row (case %#, add $add, fresh $fresh)',
  async ({ initial, add, fresh, ids }) => {
    const { user, confirm, finish, draft } = await duringPreview({ initial: drink(...initial) });
    const original = box(eight);
    // No storage event or editor render needed to detect the new login at dispatch.
    localStorage.setItem('token', 'replacement');
    await confirm('B');
    if (add) {
      change(nameField(), 'Summer');
      if (!initial.includes(seven)) await user.click(box(seven)!);
      await user.click(box(nine)!);
    }
    if (fresh) mockApiResponse('get', stock, [eight, nine]);
    else mockApiError('get', stock, 429, 'Busy');
    mockApiResponse('get', path, drink(eight));
    mockApiResponse('put', path, { ...drink(...(add ? [eight, nine] : [eight])), name: 'Summer' });
    const put = captureRequest('put', path);
    await finish();
    expect.soft(box(eight)).toBe(original);
    if (!add) change(nameField(), 'Summer');
    expect.soft(screen.queryByText(notice) !== null).toBe(add || initial.includes(seven));
    const stale = box(seven);
    if (stale instanceof HTMLInputElement && !stale.checked && !stale.disabled)
      await user.click(stale);
    expect.soft(stale).toBeNull();
    expect(draft()).toMatchObject({ name: 'Summer', ingredients: expected(ids).ingredients });
    expect(put.count()).toBe(0);
    await user.click(button('Save'));
    expect.soft(await put.body).toMatchObject(expected(ids));
    await screen.findByText('Cocktail updated');
    expect(put.count()).toBe(1);
  },
);

it('keeps mounted and newly added rows on the same stock after session replacement', async () => {
  const { queryClient, user, confirm, finish } = await duringPreview();
  await confirm();
  mockApiResponse('get', path, drink(eight));
  mockApiError('get', stock, 429, 'Busy');
  await finish();
  expect(box(seven)).toBeNull();
  localStorage.setItem('token', 'replacement');
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'token' }));
  });
  expect.soft(box(seven)).toBeNull();
  await addCategory(user);
  expect.soft(screen.queryAllByRole('checkbox', { name: seven.name })).toHaveLength(0);
  mockApiResponse('get', stock, bottles);
  await act(async () => {
    await refreshBottleStock(queryClient);
  });
  const offered = screen.getAllByRole('checkbox', { name: seven.name });
  expect(offered).toHaveLength(2);
  for (const choice of offered) expect(choice).not.toBeChecked();
  await user.click(offered[0]!);
  expect(offered[0]).toBeChecked();
});

it('does not reselect a deleted bottle from stock retained across logins before a successful read', async () => {
  const { queryClient, user, confirm, finish, draft } = await duringPreview();
  await confirm();
  mockApiResponse('get', path, drink(eight));
  mockApiError('get', stock, 429, 'Busy');
  const old = queryClient.getQueryData(qk.bottles);
  await finish();
  localStorage.setItem('token', 'replacement');
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'token' }));
  });
  expect(queryClient.getQueryData(qk.bottles)).toBe(old);
  const stale = box(seven);
  if (stale instanceof HTMLInputElement && !stale.checked && !stale.disabled)
    await user.click(stale);
  expect.soft(stale).toBeNull();
  mockApiResponse('get', stock, [eight, nine]);
  await act(async () => {
    await refreshBottleStock(queryClient);
  });
  await waitFor(() => expect(box(seven)).toBeNull());
  change(nameField(), 'Summer');
  expect.soft(draft()).toMatchObject({ ingredients: expected([8]).ingredients });
  mockApiResponse('put', path, { ...drink(eight), name: 'Summer' });
  const put = captureRequest('put', path);
  expect(put.count()).toBe(0);
  await user.click(button('Save'));
  expect.soft(await put.body).toMatchObject(expected([8]));
  await screen.findByText('Cocktail updated');
  expect(put.count()).toBe(1);
});

it.each([200, 401, 409, 429])(
  'ignores a late refusal or unconfirmed DELETE %i from the previous login',
  async (status) => {
    const request = vi.spyOn(bottlesApi, 'delete');
    const { user, queryClient, confirm, release } = await duringPreview({ status, deleted: false });
    await confirm();
    await user.click(box(nine)!);
    const keys = [qk.bottles, qk.cocktail(42)];
    for (const key of keys) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    const reads = captureRequest('get', stock);
    const details = captureRequest('get', path);
    const save = captureRequest('put', path);
    localStorage.setItem('token', 'replacement');
    release();
    await waitFor(() =>
      expect(request.mock.settledResults[0]?.type).toBe(status === 200 ? 'fulfilled' : 'rejected'),
    );
    expect.soft(reads.count()).toBe(0);
    expect(details.count()).toBe(0);
    for (const key of keys) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    expect(save.count()).toBe(0);
    expect(localStorage.getItem('token')).toBe('replacement');
    expect.soft(screen.queryByText(status === 200 ? 'Bottle deleted' : 'Old refusal')).toBeNull();
    expect(screen.queryByText(notice)).toBeNull();
    expect(queryClient.getQueryData(qk.cocktail(42))).toEqual(drink(seven, eight));
    expect(box(seven)).toBeChecked();
    expect(box(nine)).toBeChecked();
  },
);

async function forceAfterConflict(page: Awaited<ReturnType<typeof duringPreview>>) {
  const used = { ...impact, cocktails: [{ id: 42, name: 'Spritz', removedLines: 1 }] };
  const first = mockItemInUse(item, used);
  await page.acceptPreview();
  const dialog = within(await screen.findByRole('alertdialog', { name: /anyway/ }));
  expect(first.map((url) => url.search)).toEqual(['']);
  const release = holdApiResponse('delete', item, {
    message: 'Deleted',
    deleted: true,
    impact: used,
  });
  const forced = captureRequest('delete', item);
  const login = observeLogin('delete', item);
  await page.user.click(dialog.getByRole('checkbox'));
  await page.user.click(dialog.getByRole('button', { name: 'Delete anyway' }));
  expect((await forced.url).search).toBe('?force=true');
  expect(login).toEqual(['A']);
  await page.openEditor();
  return release;
}

async function deleteBeforeReplacement(forced = false) {
  const initial = drink(seven, eight);
  if (forced)
    initial.ingredients.push(
      buildCocktailIngredient({
        id: 2,
        cocktailId: 42,
        position: 1,
        sourceType: 'BOTTLE',
        bottleId: 7,
        bottle: seven,
        ingredient: null,
        preferredBottles: [],
      }),
    );
  const page = await duringPreview({ initial, stayOnBottles: forced });
  let release = page.release;
  if (forced) release = await forceAfterConflict(page);
  else await page.confirm();
  await waitFor(() => expect(page.queryClient.isFetching()).toBe(0));
  expect(screen.getAllByRole('combobox', { name: 'Source' })).toHaveLength(
    initial.ingredients.length,
  );
  change(nameField(), 'Summer');
  return { ...page, release, initial };
}

function expectNoTransfer(client: Client) {
  expect(bottleDeletions(client).getSnapshot().size).toBe(0);
  expect(screen.queryByText(/Bottle deleted/)).toBeNull();
  expect(screen.queryByText(notice)).toBeNull();
  expect(nameField()).toHaveValue('Summer');
  expect(warned()).toBe(true);
}

async function saveInB(user: ReturnType<typeof openPage>, ids: number[]) {
  mockApiResponse('put', path, {
    ...drink(...ids.map((id) => bottles.find((b) => b.id === id)!)),
    name: 'Summer',
  });
  const put = captureRequest('put', path);
  const login = observeLogin('put', path);
  await user.click(button('Save'));
  expect(await put.body).toMatchObject(expected(ids));
  await screen.findByText('Cocktail updated');
  expect(login).toEqual(['B']);
  expect(put.count()).toBe(1);
}

it.each([false, true])(
  'refreshes a rename under B after A succeeds (forced: %s)',
  async (forced) => {
    const { queryClient, user, release, draft, initial } = await deleteBeforeReplacement(forced);
    const inactive = [qk.cocktails, qk.menus, qk.menu(1)];
    for (const key of inactive) queryClient.setQueryData(key, []);
    const saved = { ...drink(eight), ...elsewhere };
    const finishDetail = holdApiResponse('get', path, saved);
    mockApiResponse('get', stock, [eight, nine]);
    const [detail, list, units, categories, availability, shortages, ingredients] = [
      path,
      stock,
      '/api/units',
      '/api/categories',
      '/api/availability/cocktails',
      '/api/shortages',
      '/api/ingredients',
    ].map((url) => observeLogin('get', url));
    const put = captureRequest('put', path);
    localStorage.setItem('token', 'replacement');
    release();
    await waitFor(() => expect(detail).toEqual(['B']));
    expect(queryClient.getQueryData(qk.cocktail(42))).toEqual(initial);
    expect(list).toEqual([]);
    expect(box(seven)).toBeChecked();
    expectNoTransfer(queryClient);
    finishDetail();
    await resumeDraft(user);
    await waitFor(() => expect(box(seven)).toBeNull());
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(queryClient.getQueryData(qk.cocktail(42))).toEqual(saved);
    expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: [eight, nine] });
    expect(draft()).toMatchObject({ name: 'Summer', ingredients: expected([8]).ingredients });
    expect(box(eight)).toBeChecked();
    expect(screen.getAllByRole('combobox', { name: 'Source' })).toHaveLength(1);
    for (const reads of [detail, list, categories, availability, shortages])
      expect(reads).toEqual(['B']);
    expect(units).toEqual(forced ? ['B'] : []);
    expect(ingredients).toEqual([]);
    for (const key of inactive) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    expectNoTransfer(queryClient);
    expect(put.count()).toBe(0);
    await saveInB(user, [8]);
  },
);

it.each([false, true])(
  'keeps 7 selectable when B still has it (reselect: %s)',
  async (reselect) => {
    const { queryClient, user, release, draft } = await deleteBeforeReplacement();
    const details = observeLogin('get', path);
    const reads = observeLogin('get', stock);
    const puts = captureRequest('put', path);
    localStorage.setItem('token', 'replacement');
    release();
    await waitFor(() => expect(reads).toEqual(['B']));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(details).toEqual(['B']);
    expect(box(seven)).toBeChecked();
    expect(box(seven)).toBeEnabled();
    if (reselect) {
      await user.click(box(seven)!);
      expect(box(seven)).not.toBeChecked();
      await user.click(box(seven)!);
    }
    const ids = reselect ? [8, 7] : [7, 8];
    expect(box(seven)).toBeChecked();
    expect(draft()).toMatchObject({ ingredients: expected(ids).ingredients });
    expectNoTransfer(queryClient);
    expect(puts.count()).toBe(0);
    await saveInB(user, ids);
  },
);

it('leaves 7 available for manual correction when B cannot read the recipe', async () => {
  const { queryClient, user, release, draft } = await deleteBeforeReplacement();
  mockApiError('get', path, 429, 'Busy');
  mockApiResponse('get', stock, [eight, nine]);
  const reads = captureRequest('get', stock);
  const puts = captureRequest('put', path);
  localStorage.setItem('token', 'replacement');
  release();
  await waitFor(() =>
    expect(queryClient.getQueryState(qk.cocktail(42))?.error).toMatchObject({ status: 429 }),
  );
  expect(queryClient.getQueryState(qk.bottles)?.isInvalidated).toBe(true);
  expect(reads.count()).toBe(0);
  expect(box(seven)).toBeChecked();
  expectNoTransfer(queryClient);
  await user.click(box(seven)!);
  expect(draft()).toMatchObject({ ingredients: expected([8]).ingredients });
  expect(puts.count()).toBe(0);
  expect(reads.count()).toBe(0);
  await saveInB(user, [8]);
});

it('takes B’s detail even if its stock fails', async () => {
  const { queryClient, user, release, draft } = await deleteBeforeReplacement();
  mockApiResponse('get', path, { ...drink(eight), ...elsewhere });
  mockApiError('get', stock, 429, 'Busy');
  const puts = captureRequest('put', path);
  localStorage.setItem('token', 'replacement');
  release();
  await waitFor(() =>
    expect(queryClient.getQueryState(qk.bottles)?.error).toMatchObject({ status: 429 }),
  );
  expect(box(seven)).toBeChecked();
  await resumeDraft(user);
  await waitFor(() => expect(box(seven)).not.toBeChecked());
  expect(draft()).toMatchObject({ ingredients: expected([8]).ingredients });
  expectNoTransfer(queryClient);
  expect(puts.count()).toBe(0);
  await saveInB(user, [8]);
});

it.each(['before', 'after'])(
  'keeps 7 until it is removed by hand when 9 is ticked %s B’s stock drops it',
  async (when) => {
    const { queryClient, user, release, draft } = await deleteBeforeReplacement();
    const before = when === 'before';
    if (before) await user.click(box(nine)!);
    if (before) mockApiResponse('get', path, drink(eight));
    else mockApiError('get', path, 429, 'Busy');
    mockApiResponse('get', stock, [eight, nine]);
    mockApiResponse(
      'put',
      path,
      { error: 'Unknown reference', details: [{ line: 0, field: 'preferredBottleIds', id: 7 }] },
      400,
    );
    const put = captureRequest('put', path);
    localStorage.setItem('token', 'replacement');
    release();
    if (!before) {
      await waitFor(() =>
        expect(queryClient.getQueryState(qk.cocktail(42))?.error).toMatchObject({ status: 429 }),
      );
      await act(async () => void (await refreshBottleStock(queryClient)));
    }
    await waitFor(() => expect(box(seven)).toBeNull());
    if (before) expect(queryClient.getQueryData(qk.cocktail(42))).toEqual(drink(eight));
    else await user.click(box(nine)!);
    expect(box(nine)).toBeChecked();
    expect(draft()).toMatchObject({ ingredients: expected([7, 8, 9]).ingredients });
    expectNoTransfer(queryClient);
    expect(put.count()).toBe(0);
    await user.click(button('Save'));
    expect(await put.body).toMatchObject(expected([7, 8, 9]));
    await screen.findByText(/no longer exists/);
    expect(
      screen.getByText('Bottle no. 7 was not found during the last save attempt'),
    ).toBeVisible();
    await user.click(button('Remove this preference'));
    expect(draft()).toMatchObject({ ingredients: expected([8, 9]).ingredients });
    expect(put.count()).toBe(1);
    await saveInB(user, [8, 9]);
  },
);

async function updateMountedStock(logout: boolean, keep: boolean) {
  const request = vi.spyOn(bottlesApi, 'delete');
  const page = await duringPreview({ stayOnBottles: true });
  const { confirm, release, queryClient } = page;
  queryClient.setQueryData(qk.cocktail(42), drink(seven, eight));
  await confirm();
  mockApiResponse('get', stock, keep ? bottles : [eight, nine]);
  const reads = observeLogin('get', stock);
  const categories = observeLogin('get', '/api/categories');
  const shortages = observeLogin('get', '/api/shortages');
  const puts = captureRequest('put', path);
  const details = captureRequest('get', path);
  if (logout) localStorage.removeItem('token');
  else localStorage.setItem('token', 'replacement');
  release();
  await waitFor(() => expect(request.mock.settledResults[0]?.type).toBe('fulfilled'));
  if (logout) {
    expect(reads).toEqual([]);
    expect(categories).toEqual([]);
    expect(shortages).toEqual([]);
    expect(screen.getByText(seven.name)).toBeVisible();
    localStorage.setItem('token', 'replacement');
  } else {
    await waitFor(() => expect(reads).toEqual(['B']));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByText(seven.name) !== null).toBe(keep);
    expect(screen.getByText(eight.name)).toBeVisible();
  }
  expect(details.count()).toBe(0);
  expect(queryClient.getQueryState(qk.cocktail(42))?.isInvalidated).toBe(true);
  expect(screen.queryByText(/Bottle deleted/)).toBeNull();
  return { ...page, reads, categories, shortages, puts };
}

function expectNoStaleEditor() {
  expect(screen.queryByRole('textbox', { name: /Name/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
}

it.each(['held', 'retry', 'unchanged', 'logout'])(
  'reopens only after reading B’s recipe following a change on the mounted stock page (%s)',
  async (mode) => {
    const keep = mode === 'unchanged';
    const { user, queryClient, visitEditor, draft, reads, categories, shortages, puts } =
      await updateMountedStock(mode === 'logout', keep);
    const finish = holdApiResponse('get', path, keep ? drink(seven, eight) : drink(eight));
    onTestFinished(finish);
    if (mode === 'retry')
      server.use(
        http.get(path, () => HttpResponse.json({ error: 'Busy' }, { status: 429 }), { once: true }),
      );
    const details = observeLogin('get', path);
    await visitEditor();
    if (mode === 'retry') {
      const retry = await screen.findByRole('button', { name: 'Retry' });
      expect(queryClient.getQueryState(qk.cocktail(42))?.error).toMatchObject({ status: 429 });
      expectNoStaleEditor();
      expect(puts.count()).toBe(0);
      await user.click(retry);
    }
    await waitFor(() => expect(details).toEqual(mode === 'retry' ? ['B', 'B'] : ['B']));
    expect(screen.getByText('Loading...')).toBeVisible();
    expectNoStaleEditor();
    expect(puts.count()).toBe(0);
    finish();
    await screen.findByRole('textbox', { name: /Name/ });
    await waitFor(() => expect(box(eight)).toBeChecked());
    if (keep) expect(box(seven)).toBeChecked();
    else expect(box(seven)).toBeNull();
    expect(reads).toEqual(['B']);
    expect(categories).toEqual(['B']);
    expect(shortages).not.toContain('other');
    change(nameField(), 'Summer');
    const ids = keep ? [7, 8] : [8];
    expect(draft()).toMatchObject({ ingredients: expected(ids).ingredients });
    expectNoTransfer(queryClient);
    expect(puts.count()).toBe(0);
    await saveInB(user, ids);
  },
);

it.each(['before opening', 'during loading'])(
  'waits for B’s GET after a second deletion writes to the cache %s',
  async (when) => {
    const { user, queryClient, confirmSecond, secondRelease, visitEditor, draft, puts } =
      await updateMountedStock(false, false);
    const key = qk.cocktail(42);
    expect(queryClient.getQueryData(key)).toEqual(drink(seven, eight));
    const second = observeLogin('delete', stock + '/8');
    const row = screen.getByText(eight.name).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Delete' }));
    await confirmSecond();
    expect(second).toEqual(['B']);
    const during = when === 'during loading';
    const first = holdApiResponse('get', path, drink(eight));
    onTestFinished(first);
    const earlier = observeLogin('get', path);
    if (during) {
      await visitEditor();
      await waitFor(() => expect(earlier).toEqual(['B']));
      expectNoStaleEditor();
    }

    mockApiResponse('get', stock, [nine]);
    const freshStock = observeLogin('get', stock);
    const finish = holdApiResponse('get', path, drink());
    onTestFinished(finish);
    if (!during)
      server.use(
        http.get(path, () => HttpResponse.json({ error: 'Busy' }, { status: 429 }), { once: true }),
      );
    const details = observeLogin('get', path);
    secondRelease();
    await screen.findByText('Bottle deleted');
    await waitFor(() =>
      expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: [nine] }),
    );
    expect(freshStock).toEqual(['B']);
    expect(queryClient.getQueryData(key)).toEqual(drink(seven));
    if (!during) {
      expect(details).toEqual([]);
      await visitEditor();
      const retry = await screen.findByRole('button', { name: 'Retry' });
      expect(queryClient.getQueryState(key)?.error).toMatchObject({ status: 429 });
      expectNoStaleEditor();
      await user.click(retry);
    }
    await waitFor(() => expect(details).toEqual(during ? ['B'] : ['B', 'B']));
    expectNoStaleEditor();
    expect(screen.getByText('Loading...')).toBeVisible();
    expect(puts.count()).toBe(0);
    finish();
    await screen.findByRole('textbox', { name: /Name/ });
    expect(queryClient.getQueryData(key)).toEqual(drink());
    expect(box(seven)).toBeNull();
    expect(box(eight)).toBeNull();
    expect(box(nine)).not.toBeChecked();
    change(nameField(), 'Summer');
    expect(draft()).toMatchObject({ ingredients: expected([]).ingredients });
    expect(puts.count()).toBe(0);
    await saveInB(user, []);
  },
);

it('keeps an ordinarily invalidated recipe editable during a background read', async () => {
  const { queryClient, openEditor, draft } = await duringPreview({ stayOnBottles: true });
  queryClient.setQueryData(qk.cocktail(42), drink(seven, eight));
  await queryClient.invalidateQueries({ queryKey: qk.cocktail(42) });
  const finish = holdApiResponse('get', path, { error: 'Busy' }, 429);
  const detail = observeLogin('get', path);
  await openEditor();
  expect(detail).toEqual(['A']);
  change(nameField(), 'Summer');
  expect(button('Save')).toBeEnabled();
  finish();
  await waitFor(() =>
    expect(queryClient.getQueryState(qk.cocktail(42))?.error).toMatchObject({ status: 429 }),
  );
  expect(draft()).toMatchObject({ name: 'Summer', ingredients: expected([7, 8]).ingredients });
  expectNoTransfer(queryClient);
});

it('keeps a local token rotation in the same login during deletion', async () => {
  const { confirm, finish } = await duringPreview();
  await confirm();
  storeSessionToken('rotated');
  mockApiResponse('get', path, drink(eight));
  mockApiError('get', stock, 429, 'Busy');
  await finish();
  expect(screen.getByText(notice)).toBeVisible();
  expect(box(seven)).toBeNull();
  expect(box(eight)).toBeChecked();
  expect(warned()).toBe(false);
});
