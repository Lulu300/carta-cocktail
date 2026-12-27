import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, within, waitFor } from '../../test/test-utils';
import {
  button,
  link,
  openPage,
  openWithDelayedPage,
  warned,
  change,
} from '../../test/unsavedChanges';
import { getFileInput } from '../../test/fileInput';
import {
  captureRequest,
  holdApiResponse,
  mockApiError,
  mockApiResponse,
  mockNetworkError,
} from '../../test/msw/utils';
import { buildCategory, buildCocktail, buildIngredientRef } from '../../test/factories';
import CocktailsPage from '../../pages/admin/CocktailsPage';
import BottlesPage from '../../pages/admin/BottlesPage';

const recipe = (name: string) =>
  JSON.stringify({ version: 1, cocktail: { name, ingredients: [], instructions: [] } });
const preview = '/api/cocktails/import/preview';
const confirm = '/api/cocktails/import/confirm';
const stockPreview = '/api/bottles/import/preview';
const stockConfirm = '/api/bottles/import/confirm';
const file = new File(['mock'], 'stock.csv');
const drink = new File([recipe('Mai Tai')], 'drink.json');
const emptyPreview = {
  cocktail: { name: 'Mai Tai', alreadyExists: false },
  categories: [],
  ingredients: [],
  units: [],
  bottles: [],
  negativeQuantities: [],
};
const rows = {
  payload: { version: 1, bottles: [], categories: [] },
  categories: [],
  bottles: [],
  errors: [],
  warnings: [],
};
const completed = { created: { bottles: 1 }, skippedNoCategory: 0, duplicatesCreated: 0 };

afterEach(() => {
  vi.restoreAllMocks();
});

function holdReads() {
  const read = vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(() => {});
  return (index: number, text: string) =>
    act(async () => {
      const reader = read.mock.contexts[index];
      if (!(reader instanceof FileReader)) throw new Error('Missing read ' + index);
      Object.defineProperty(reader, 'result', { value: text });
      reader.dispatchEvent(new ProgressEvent('load'));
    });
}

function drop(candidate: File) {
  fireEvent.drop(screen.getByRole('button', { name: /Drop a JSON/ }), {
    dataTransfer: { files: [candidate] },
  });
}

function trackRecipes() {
  mockApiResponse('post', preview, emptyPreview);
  const previews = captureRequest('post', preview);
  const writes = captureRequest('post', confirm);
  return async (user: ReturnType<typeof openPage>, name: string) => {
    await user.click(button('Next'));
    await screen.findByText('No dependencies to resolve');
    expect(await previews.body).toEqual(JSON.parse(recipe(name)));
    expect(previews.count()).toBe(1);
    expect(writes.count()).toBe(0);
  };
}

it.each(['A first', 'A during question', 'A last'])(
  'requires one decision before a second read replaces a pending first file (%s)',
  async (order) => {
    const release = holdReads();
    const check = trackRecipes();
    const user = openPage('', { dashboard: <CocktailsPage /> });
    await user.click(button('Import'));
    await user.upload(getFileInput(), drink);
    drop(new File([recipe('Fizz')], drink.name));
    if (order === 'A first') await release(0, recipe('Mai Tai'));
    await release(1, recipe('Fizz'));
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    if (order === 'A during question') await release(0, recipe('Mai Tai'));
    expect(button('Stay')).toHaveFocus();
    await user.click(button('Discard'));
    if (order === 'A last') await release(0, recipe('Mai Tai'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('Fizz')).toBeVisible();
    await check(user, 'Fizz');
  },
);

it.each(['valid', 'invalid JSON', 'wrong extension'])(
  'keeps the first pending recipe after a rejected second file (%s)',
  async (kind) => {
    const release = holdReads();
    const check = trackRecipes();
    const user = openPage('', { dashboard: <CocktailsPage /> });
    await user.click(button('Import'));
    drop(drink);
    if (kind === 'wrong extension') drop(new File(['x'], 'bad.txt'));
    else {
      await user.upload(getFileInput(), new File([recipe('Fizz')], 'fizz.json'));
      await release(1, kind === 'valid' ? recipe('Fizz') : '{}');
    }
    if (kind === 'valid') await user.click(button('Stay'));
    else expect(screen.getByText('Invalid JSON file')).toBeVisible();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(warned()).toBe(true);
    await release(0, recipe('Mai Tai'));
    expect(screen.getByText(drink.name)).toBeVisible();
    await check(user, 'Mai Tai');
  },
);

it('retains the second read when the first one fails before it finishes', async () => {
  const release = holdReads();
  const check = trackRecipes();
  const user = openPage('', { dashboard: <CocktailsPage /> });
  await user.click(button('Import'));
  drop(drink);
  drop(new File([recipe('Fizz')], 'second.json'));
  await release(0, '{}');
  expect(warned()).toBe(true);
  await release(1, recipe('Fizz'));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.getByText('second.json')).toBeVisible();
  expect(screen.queryByText('Invalid JSON file')).toBeNull();
  await check(user, 'Fizz');
});

it('treats a new upload during a slow departure as a new choice even while reading', async () => {
  const release = holdReads();
  const { user, finish } = openWithDelayedPage('', 'units', <CocktailsPage />);
  await user.click(button('Import'));
  await user.upload(getFileInput(), drink);
  await user.click(link('Units'));
  await user.click(button('Leave'));
  expect(location.pathname).toBe('/admin/units');
  await act(async () => drop(new File([recipe('Fizz')], 'fizz.json')));
  await waitFor(() => expect(location.pathname).toBe('/admin'));
  await finish();
  await release(1, recipe('Fizz'));
  await user.click(button('Stay'));
  await release(0, recipe('Mai Tai'));
  expect(screen.getByText('Mai Tai')).toBeVisible();
});

function escape() {
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
}

async function start(kind: 'bottles' | 'cocktails') {
  const user = openPage('', {
    dashboard: kind === 'bottles' ? <BottlesPage /> : <CocktailsPage />,
  });
  await user.click(button('Import'));
  expect(warned()).toBe(false);
  await user.upload(getFileInput(), kind === 'bottles' ? file : drink);
  await screen.findByText(kind === 'bottles' ? 'stock.csv' : 'drink.json');
  return user;
}

it('retains the parsed recipe after returning from preview and declining a replacement ZIP', async () => {
  const user = await start('cocktails');
  const check = trackRecipes();
  await check(user, 'Mai Tai');
  await user.click(button('Back'));
  drop(new File(['batch'], 'recipes.zip'));
  await user.click(await screen.findByRole('button', { name: 'Stay' }));
  expect(screen.getByText('Mai Tai')).toBeVisible();
  expect(warned()).toBe(true);
});

it('guards the selection while the first recipe is being read, including the same question after parsing', async () => {
  const user = openPage('cocktails', { list: <CocktailsPage /> });
  await user.click(button('Import'));
  const read = vi.spyOn(FileReader.prototype, 'readAsText').mockImplementationOnce(() => {});
  try {
    await user.upload(getFileInput(), drink);
    expect(warned()).toBe(true);
    escape();
    const stay = button('Stay');
    const reader = read.mock.contexts[0];
    if (!(reader instanceof FileReader)) throw new Error('Expected to read the selected file');
    await act(async () => {
      Object.defineProperty(reader, 'result', { value: recipe('Mai Tai') });
      reader.dispatchEvent(new ProgressEvent('load'));
    });
    expect(stay).toHaveFocus();
    await user.click(stay);
    expect(screen.getByText('drink.json')).toBeVisible();
    expect(button('Next')).toBeEnabled();
  } finally {
    read.mockRestore();
  }
});

it('does not keep a draft when there is no usable recipe', async () => {
  const user = openPage('cocktails', { list: <CocktailsPage /> });
  await user.click(button('Import'));
  await user.upload(getFileInput(), new File(['{}'], 'broken.json'));
  await screen.findByText('Invalid JSON file');
  expect(warned()).toBe(false);
  escape();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it.each(['bottles', 'cocktails'] as const)(
  'protects just the selected file on %s and allows the next navigation',
  async (kind) => {
    const user = await start(kind);
    const next = button('Next');
    const modal = screen.getByRole('dialog');
    fireEvent.pointerDown(modal, { clientX: -10, clientY: -10 });
    fireEvent.click(modal, { clientX: -10, clientY: -10 });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    escape();
    expect(button('Stay')).toHaveFocus();
    expect(warned()).toBe(true);
    await user.click(button('Stay'));
    expect(next).toBeEnabled();
    expect(screen.getByText(kind === 'bottles' ? 'stock.csv' : 'drink.json')).toBeVisible();
    await user.click(button('Close'));
    escape();
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    await user.click(button('Discard'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(warned()).toBe(false);
    await user.click(link('Units'));
    expect(await screen.findByText('Unit list')).toBeVisible();
  },
);

it.each(['bottles', 'cocktails'] as const)(
  'keeps the selection after a failed %s preview',
  async (kind) => {
    mockApiError('post', kind === 'bottles' ? stockPreview : preview, 400, 'Preview refused');
    const user = await start(kind);
    await user.click(button('Next'));
    await screen.findByText('Preview refused');
    escape();
    await user.click(button('Stay'));
    expect(screen.getByText('Preview refused')).toBeVisible();
    if (kind === 'cocktails') await user.click(button('Back'));
    expect(button('Next')).toBeEnabled();
    await user.click(link('Units'));
    await user.click(button('Stay'));
    expect(button('Next')).toBeEnabled();
    escape();
    await user.click(button('Discard'));
    expect(warned()).toBe(false);
  },
);

it.each(['bottles', 'cocktails'] as const)(
  'only replaces the %s file after consent',
  async (kind) => {
    const user = await start(kind);
    const replacement = new File([recipe('Fizz')], 'replacement.json');
    await user.upload(getFileInput(), replacement);
    await user.click(await screen.findByRole('button', { name: 'Stay' }));
    expect(screen.getByText(kind === 'bottles' ? 'stock.csv' : 'drink.json')).toBeVisible();
    await user.upload(getFileInput(), replacement);
    await user.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(screen.getByText('replacement.json')).toBeVisible();
    expect(warned()).toBe(true);
  },
);

it('guards only destructive Back steps and keeps the chosen category on refusal', async () => {
  const ref = buildCategory({ name: 'Rhum' });
  mockApiResponse('post', stockPreview, {
    ...rows,
    payload: { ...rows.payload, categories: [ref] },
    categories: [{ ref, status: 'missing', existingMatch: null }],
  });
  const user = await start('bottles');
  await user.click(button('Next'));
  const name = await screen.findByLabelText('Name');
  await user.type(name, ' Gold');
  await user.click(button('Next'));
  await user.click(button('Back'));
  await user.click(button('Back'));
  await user.click(button('Stay'));
  expect(screen.getByLabelText('Name')).toHaveValue('Rhum Gold');
  await user.click(button('Back'));
  await user.click(button('Discard'));
  expect(screen.getByText('stock.csv')).toBeVisible();
  expect(warned()).toBe(true);
});

it('cancels a slow departure on a later manual stock choice and allows leaving again', async () => {
  const ref = buildCategory({ name: 'Rhum' });
  mockApiResponse('post', stockPreview, {
    ...rows,
    payload: { ...rows.payload, categories: [ref] },
    categories: [{ ref, status: 'missing', existingMatch: null }],
  });
  const { user, finish } = openWithDelayedPage('', 'units', <BottlesPage />);
  await user.click(button('Import'));
  await user.upload(getFileInput(), file);
  await user.click(button('Next'));
  const name = await screen.findByLabelText('Name');
  await user.click(link('Units'));
  await user.click(button('Leave'));
  expect(location.pathname).toBe('/admin/units');
  await act(async () => {
    change(name, 'Rum Gold');
  });
  await waitFor(() => expect(location.pathname).toBe('/admin'));
  await finish();
  expect(name).toHaveValue('Rum Gold');
  await user.click(link('Units'));
  await user.click(button('Leave'));
  await screen.findByText('Unit list');
});

it('does not mistake an incoming recipe preview for a new edit after leaving', async () => {
  const release = holdApiResponse('post', preview, emptyPreview);
  const { user, finish } = openWithDelayedPage('', 'units', <CocktailsPage />);
  await user.click(button('Import'));
  await user.upload(getFileInput(), drink);
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  await user.click(link('Units'));
  await user.click(button('Leave'));
  release();
  await screen.findByText('No dependencies to resolve');
  await finish();
  await screen.findByText('Unit list');
  expect(warned()).toBe(false);
});

const rum = buildCategory({ id: 1, name: 'Rhum' });
const gold = buildCategory({ id: 2, name: 'Gold' });
const product = {
  name: 'Reserva',
  categoryName: rum.name,
  capacityMl: 700,
  remainingPercent: 100,
  quantity: 1,
  alcoholPercentage: null,
  purchasePrice: null,
  location: null,
  openedAt: null,
  isApero: false,
  isDigestif: false,
};
const stockRows = {
  ...rows,
  payload: { version: 1, categories: [rum], bottles: [product] },
  categories: [{ ref: rum, status: 'matched', existingMatch: rum }],
  bottles: [{ ref: product, needsCategory: false, potentialDuplicates: [] }],
};
const destination = () => screen.getByRole('combobox', { name: 'Category' });

async function openStockRows(recover = false) {
  mockApiResponse('get', '/api/categories', [rum, gold]);
  mockApiResponse('post', stockPreview, stockRows);
  mockNetworkError('post', stockConfirm);
  const writes = captureRequest('post', stockConfirm);
  const user = await start('bottles');
  await user.click(button('Next'));
  await screen.findByRole('region', { name: 'Check the rows' });
  if (recover) {
    await user.click(button('Next'));
    await user.click(button('Confirm import'));
    await user.click(await screen.findByRole('button', { name: 'Preview again' }));
    await screen.findByRole('region', { name: 'Check the rows' });
  }
  return { user, writes };
}

it.each([false, true])(
  'treats the restored file category as unchanged during recovery=%s',
  async (recover) => {
    const { user, writes } = await openStockRows(recover);
    await user.selectOptions(destination(), 'Gold');
    await user.selectOptions(destination(), '');
    expect(destination()).toHaveDisplayValue('Rhum');
    if (recover) escape();
    else await user.click(button('Back'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    if (!recover) expect(screen.getByText('stock.csv')).toBeVisible();
    expect(warned()).toBe(true);
    await user.click(link('Units'));
    await user.click(button('Stay'));
    if (recover) {
      await user.click(button('Import'));
      expect(button('Preview again')).toBeEnabled();
    }
    expect(writes.count()).toBe(Number(recover));
  },
);

it('keeps recovery on category filter changes and guards the next actual exit', async () => {
  const { user, writes } = await openStockRows(true);
  escape();
  const idx = window.history.state.idx;
  await user.type(screen.getByRole('combobox', { name: 'Filter by category' }), 'gol');
  await user.click(screen.getByRole('option', { name: 'Gold' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(window.location.search).toBe('?categoryId=2');
  await user.click(button('Clear'));
  expect(window.location.search).toBe('');
  expect(window.history.state.idx).toBe(idx);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await user.click(button('Import'));
  expect(button('Preview again')).toBeEnabled();
  escape();
  await user.click(link('Units'));
  await user.click(button('Stay'));
  await user.click(button('Import'));
  expect(button('Preview again')).toBeEnabled();
  escape();
  await user.click(link('Units'));
  await user.click(button('Leave'));
  await screen.findByText('Unit list');
  expect(writes.count()).toBe(1);
});

it('distinguishes an explicit stock id from the original category name until a row is restored', async () => {
  const { user } = await openStockRows();
  await user.selectOptions(destination(), 'Gold');
  await user.selectOptions(destination(), 'Rhum');
  await user.click(button('Back'));
  await user.click(button('Stay'));
  await user.click(button('Skip Reserva'));
  await user.click(button('Back'));
  await user.click(button('Stay'));
  await user.click(button('Restore Reserva'));
  await user.click(button('Back'));
  expect(screen.getByText('stock.csv')).toBeVisible();
});

it('restores the initial unassigned category for ambiguous matches', async () => {
  const ref = { ...rum, name: 'rhum' };
  const matches = [rum, { ...gold, name: 'RHUM' }];
  mockApiResponse('get', '/api/categories', matches);
  mockApiResponse('post', stockPreview, {
    ...rows,
    payload: { ...rows.payload, categories: [ref] },
    categories: [{ ref, status: 'ambiguous', existingMatch: null, ambiguousMatches: matches }],
  });
  const user = await start('bottles');
  await user.click(button('Next'));
  await user.click(await screen.findByRole('button', { name: 'Create' }));
  await user.click(button('Use existing'));
  expect(button('Next')).toBeDisabled();
  await user.click(button('Back'));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.getByText('stock.csv')).toBeVisible();
});

it('does not cancel departure on a repeated Create choice', async () => {
  mockApiResponse('post', stockPreview, {
    ...rows,
    payload: { ...rows.payload, categories: [rum] },
    categories: [{ ref: rum, status: 'missing', existingMatch: null }],
  });
  const { user, finish } = openWithDelayedPage('', 'units', <BottlesPage />);
  await user.click(button('Import'));
  await user.upload(getFileInput(), file);
  await user.click(button('Next'));
  const name = await screen.findByLabelText('Name');
  change(name, 'Rum Gold');
  change(name, 'Rhum');
  await user.click(link('Units'));
  await user.click(button('Leave'));
  await user.click(button('Create'));
  await finish();
  await screen.findByText('Unit list');
});

it.each(['release', 'stay', 'discard'])(
  'does not revive an old stock check after %s',
  async (order) => {
    const { user, writes } = await openStockRows(true);
    await user.selectOptions(destination(), 'Gold');
    const release = holdApiResponse('get', '/api/bottles', []);
    const reads = captureRequest('get', '/api/bottles');
    await user.click(button('Next'));
    await screen.findByRole('region', { name: /Checking stock in/ });
    escape();
    expect(button('Stay')).toHaveFocus();
    if (order !== 'release') await user.click(button(order === 'stay' ? 'Stay' : 'Discard'));
    release();
    if (order === 'discard') {
      await user.click(button('Import'));
      await screen.findByRole('region', { name: 'Import outcome unknown' });
      expect(screen.queryByRole('button', { name: 'Confirm import' })).toBeNull();
    } else {
      await screen.findByRole('region', { name: 'Import summary' });
      expect(screen.queryByRole('alertdialog')).toBeNull();
      await user.click(button('Back'));
      expect(destination()).toHaveDisplayValue('Gold');
    }
    expect([writes.count(), reads.count()]).toEqual([1, 1]);
  },
);

const ingredientPreview = {
  ...emptyPreview,
  ingredients: [
    {
      ref: buildIngredientRef({ name: 'Lime', key: 'Lime', icon: '🍋' }),
      status: 'missing',
      existingMatch: null,
    },
  ],
};
const emoji = () => screen.getByRole('textbox', { name: 'Custom emoji' });

it('holds the page on an unapplied ingredient emoji typed after approving a slow departure', async () => {
  mockApiResponse('post', preview, ingredientPreview);
  const { user, finish } = openWithDelayedPage('', 'units', <CocktailsPage />);
  await user.click(button('Import'));
  await user.upload(getFileInput(), drink);
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  await screen.findByLabelText('Custom emoji');
  await user.click(link('Units'));
  await user.click(button('Leave'));
  await act(async () => {
    change(emoji(), '🥝');
  });
  await waitFor(() => expect(location.pathname).toBe('/admin'));
  await finish();
  expect(emoji()).toHaveValue('🥝');
});

it('keeps an unapplied emoji across collapse and summary without sending it', async () => {
  mockApiResponse('post', preview, ingredientPreview);
  mockApiResponse('post', confirm, buildCocktail(), 201);
  const sent = captureRequest('post', confirm);
  const user = await start('cocktails');
  await user.click(button('Next'));
  change(await screen.findByLabelText('Custom emoji'), '🥝');
  const toggle = screen.getByRole('button', { name: /^Lime/ });
  await user.click(toggle);
  await user.click(toggle);
  expect(emoji()).toHaveValue('🥝');
  await user.click(button('Next'));
  await user.click(button('Back'));
  expect(emoji()).toHaveValue('🥝');
  await user.click(button('Next'));
  await user.click(button('Confirm import'));
  expect(await sent.body).toMatchObject({
    resolutions: { ingredients: { Lime: { data: { icon: '🍋' } } } },
  });
  expect(sent.count()).toBe(1);
});

it.each([201, 409])(
  'keeps pending icons local to each ingredient and recipe when a batch answers %i',
  async (status) => {
    const mint = {
      ref: buildIngredientRef({ name: 'Mint', key: 'Mint', icon: '🌿' }),
      status: 'missing',
      existingMatch: null,
    };
    mockApiResponse('post', preview, {
      ...ingredientPreview,
      ingredients: [...ingredientPreview.ingredients, mint],
    });
    const release = holdApiResponse(
      'post',
      confirm,
      status === 201 ? buildCocktail() : { error: 'Conflict' },
      status,
    );
    const writes = captureRequest('post', confirm);
    const user = openPage('', { dashboard: <CocktailsPage /> });
    await user.click(button('Import'));
    drop(new File(['batch'], 'recipes.zip'));
    await screen.findByText('2 cocktails found in ZIP');
    await user.click(button('Next'));
    const inputs = () => screen.getAllByLabelText('Custom emoji');
    await screen.findAllByLabelText('Custom emoji');
    change(inputs()[0]!, '🥝');
    change(inputs()[1]!, '🌱');
    await user.click(screen.getAllByRole('button', { name: 'OK' })[1]!);
    await user.click(button('Next'));
    await user.click(button('Confirm import'));
    expect(await writes.body).toMatchObject({
      resolutions: {
        ingredients: { Lime: { data: { icon: '🍋' } }, Mint: { data: { icon: '🌱' } } },
      },
    });
    escape();
    expect(button('Stay')).toHaveFocus();
    release();
    if (status === 201) {
      await screen.findByText(/Importing 2 of 2/);
      await screen.findAllByLabelText('Custom emoji');
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(inputs()[0]).toHaveValue('');
    } else {
      await screen.findByText('Conflict');
      await user.click(button('Stay'));
      await user.click(button('Try again'));
      expect(inputs()[0]).toHaveValue('🥝');
    }
    expect(inputs()[1]).toHaveValue('');
    expect(writes.count()).toBe(1);
  },
);

it('keeps a closed bottle session protected on page exit and never resends a lost confirmation', async () => {
  mockApiResponse('post', stockPreview, rows);
  mockNetworkError('post', stockConfirm);
  const writes = captureRequest('post', stockConfirm);
  const user = await start('bottles');
  await user.click(button('Next'));
  await screen.findByRole('region', { name: 'Check the rows' });
  await user.click(button('Next'));
  await user.click(button('Confirm import'));
  await screen.findByRole('region', { name: 'Import outcome unknown' });
  escape();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(button('Import')).toHaveFocus();
  expect(warned()).toBe(true);
  await user.click(button('Import'));
  expect(button('Preview again')).toBeEnabled();
  escape();
  await user.click(link('Units'));
  await user.click(button('Stay'));
  await user.click(button('Import'));
  expect(button('Preview again')).toBeEnabled();
  await user.click(link('Units'));
  await user.click(button('Leave'));
  expect(await screen.findByText('Unit list')).toBeVisible();
  expect(writes.count()).toBe(1);
});

it('does not warn for the recovery notice alone once the selected file is gone', async () => {
  mockApiResponse('post', stockPreview, rows);
  mockNetworkError('post', stockConfirm);
  const writes = captureRequest('post', stockConfirm);
  const user = await start('bottles');
  await user.click(button('Next'));
  await screen.findByRole('region', { name: 'Check the rows' });
  await user.click(button('Next'));
  await user.click(button('Confirm import'));
  await screen.findByRole('region', { name: 'Import outcome unknown' });
  await user.click(await screen.findByRole('button', { name: 'Preview again' }));
  await screen.findByRole('region', { name: 'Check the rows' });
  await user.click(button('Back'));
  fireEvent.change(getFileInput(), { target: { files: [new File(['bad'], 'wrong.txt')] } });
  await user.click(button('Discard'));
  expect(warned()).toBe(false);
  escape();
  await user.click(link('Units'));
  await screen.findByText('Unit list');
  expect(writes.count()).toBe(1);
});

it('keeps the submitted bottle session across Escape and clears the guard on success', async () => {
  mockApiResponse('post', stockPreview, rows);
  const release = holdApiResponse('post', stockConfirm, completed, 201);
  const user = await start('bottles');
  await user.click(button('Next'));
  await screen.findByRole('region', { name: 'Check the rows' });
  await user.click(button('Next'));
  await user.click(button('Confirm import'));
  escape();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(warned()).toBe(true);
  await user.click(button('Import'));
  expect(screen.queryByRole('button', { name: 'Confirm import' })).toBeNull();
  release();
  await screen.findByRole('region', { name: /1 bottle imported/ });
  expect(warned()).toBe(false);
  escape();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('drops an obsolete local question when the submitted recipe succeeds', async () => {
  mockApiResponse('post', preview, emptyPreview);
  const release = holdApiResponse('post', confirm, buildCocktail(), 201);
  const user = await start('cocktails');
  await user.click(button('Next'));
  await screen.findByText('No dependencies to resolve');
  await user.click(button('Next'));
  await user.click(button('Confirm import'));
  escape();
  expect(button('Stay')).toHaveFocus();
  release();
  await screen.findByText('Cocktail imported successfully!');
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(warned()).toBe(false);
  escape();
  expect(screen.queryByRole('dialog')).toBeNull();
});

vi.mock('jszip', () => ({
  default: {
    loadAsync: async () => ({
      files: Object.fromEntries(
        ['One', 'Two'].map((name) => [name + '.json', { async: async () => recipe(name) }]),
      ),
    }),
  },
}));

it('only skips a failed recipe after consent and ends without prompting again', async () => {
  mockApiError('post', preview, 400, 'Preview refused');
  const previews = captureRequest('post', preview);
  const user = openPage('cocktails', { list: <CocktailsPage /> });
  await user.click(button('Import'));
  await user.upload(getFileInput(), new File(['zip'], 'batch.zip'));
  await screen.findByText('2 cocktails found in ZIP');
  await user.click(button('Next'));
  await user.click(await screen.findByRole('button', { name: 'Skip this cocktail' }));
  await user.click(button('Stay'));
  expect(previews.count()).toBe(1);
  await user.click(button('Skip this cocktail'));
  await user.click(button('Discard'));
  await user.click(await screen.findByRole('button', { name: 'See the summary' }));
  await user.click(button('Discard'));
  await screen.findByText('Batch import complete');
  expect(previews.count()).toBe(2);
  expect(warned()).toBe(false);
  escape();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('guards the remaining recipes of a batch until its final summary', async () => {
  mockApiResponse('post', preview, emptyPreview);
  mockApiResponse('post', confirm, buildCocktail(), 201);
  const user = openPage('cocktails', { list: <CocktailsPage /> });
  await user.click(button('Import'));
  await user.upload(getFileInput(), new File(['zip'], 'batch.zip'));
  await screen.findByText('2 cocktails found in ZIP');
  await user.click(button('Next'));
  for (let index = 0; index < 2; index++) {
    await screen.findByText('No dependencies to resolve');
    if (index === 1) {
      escape();
      await user.click(button('Stay'));
      expect(screen.getByText(/Importing 2 of 2/)).toBeVisible();
    }
    await user.click(button('Next'));
    await user.click(button('Confirm import'));
  }
  await screen.findByText('Batch import complete');
  expect(warned()).toBe(false);
  await user.click(
    within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' })[1]!,
  );
  expect(screen.queryByRole('alertdialog')).toBeNull();
});
