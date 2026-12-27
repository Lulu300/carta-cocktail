import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, within, waitFor } from '../../test/test-utils';
import {
  button,
  escapeDialog as escape,
  uploadImport,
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
} from '../../test/msw/utils';
import { buildBottleRef, buildCocktail, buildIngredientRef } from '../../test/factories';
import CocktailsPage from '../../pages/admin/CocktailsPage';
import BottlesPage from '../../pages/admin/BottlesPage';

const recipe = (name: string) =>
  JSON.stringify({ version: 1, cocktail: { name, ingredients: [], instructions: [] } });
const preview = '/api/cocktails/import/preview';
const confirm = '/api/cocktails/import/confirm';
const stockPreview = '/api/bottles/import/preview';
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

it.each(['pending', 'stay', 'discard', 'third'] as const)(
  'handles an invalid first read after a valid candidate (%s)',
  async (mode) => {
    const release = holdReads();
    const check = trackRecipes();
    const user = openPage('', { dashboard: <CocktailsPage /> });
    await user.click(button('Import'));
    drop(drink);
    drop(new File([recipe('Fizz')], 'second.json'));
    await release(1, recipe('Fizz'));
    expect(button('Stay')).toHaveFocus();
    if (mode === 'stay' || mode === 'discard')
      await user.click(button(mode === 'stay' ? 'Stay' : 'Discard'));
    if (mode === 'third') drop(new File([recipe('Sour')], 'third.json'));
    await release(0, '{}');
    if (mode === 'third') await release(2, recipe('Sour'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    if (mode === 'stay') {
      expect(screen.getByText('Invalid JSON file')).toBeVisible();
      expect(warned()).toBe(false);
      expect(screen.queryByText('Fizz')).toBeNull();
      return;
    }
    expect(warned()).toBe(true);
    expect(screen.queryByText('Invalid JSON file')).toBeNull();
    expect(screen.getByText(mode === 'third' ? 'third.json' : 'second.json')).toBeVisible();
    escape();
    await user.click(button('Stay'));
    await check(user, mode === 'third' ? 'Sour' : 'Fizz');
  },
);

async function pendingPair() {
  const release = holdReads();
  const user = openPage('cocktails', { list: <CocktailsPage /> });
  await user.click(button('Import'));
  drop(drink);
  drop(new File([recipe('Fizz')], 'second.json'));
  return { user, release };
}

it.each(['Stay', 'Leave'])(
  'holds Back until the user chooses %s when only B is valid',
  async (answer) => {
    history.pushState({ idx: 0 }, '', '/admin/units?source=initial');
    const { user, release } = await pendingPair();
    const check = trackRecipes();
    history.back();
    const stay = await screen.findByRole('button', { name: 'Stay' });
    await waitFor(() => expect(history.state.idx).toBe(1));
    const question = screen.getByRole('alertdialog');
    await release(1, recipe('Fizz'));
    await release(0, '{}');
    expect(screen.getAllByRole('alertdialog')).toEqual([question]);
    expect(stay).toHaveFocus();
    expect(location.pathname).toBe('/admin/cocktails');
    expect(history.state.idx).toBe(1);
    expect(warned()).toBe(true);
    await user.click(button(answer));
    if (answer === 'Leave') {
      await screen.findByText('Unit list');
      expect(location.search).toBe('?source=initial');
      expect(history.state.idx).toBe(0);
      expect(warned()).toBe(false);
    } else {
      expect(screen.getByText('second.json')).toBeVisible();
      expect(screen.queryByText('Invalid JSON file')).toBeNull();
      escape();
      await user.click(button('Stay'));
      await check(user, 'Fizz');
    }
  },
);

it.each([
  ['B first', 'Fizz'],
  ['A first', 'Fizz'],
  ['A valid', 'Mai Tai'],
  ['third', 'Sour'],
])('keeps the exit question separate from the pending recipe (%s)', async (order, expected) => {
  const { user, release } = await pendingPair();
  const check = trackRecipes();
  if (order === 'third') drop(new File([recipe('Sour')], 'third.json'));
  escape();
  const stay = button('Stay');
  if (order === 'A first') await release(0, '{}');
  if (order === 'third') await release(2, recipe('Sour'));
  await release(1, recipe('Fizz'));
  expect(stay).toHaveFocus();
  await user.click(stay);
  if (order !== 'A first') await release(0, order === 'A valid' ? recipe('Mai Tai') : '{}');
  expect(warned()).toBe(true);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.queryByText('Invalid JSON file')).toBeNull();
  expect(screen.getByText(expected)).toBeVisible();
  if (expected === 'Fizz') expect(screen.getByText('second.json')).toBeVisible();
  escape();
  await user.click(button('Stay'));
  await check(user, expected);
});

it('drops an unoffered candidate on unmount and ignores the earlier read after reopening', async () => {
  const { user, release } = await pendingPair();
  const check = trackRecipes();
  escape();
  await release(1, recipe('Fizz'));
  await user.click(button('Discard'));
  await user.click(button('Import'));
  drop(new File([recipe('Sour')], 'third.json'));
  await release(2, recipe('Sour'));
  await release(0, '{}');
  expect(screen.queryByText('Invalid JSON file')).toBeNull();
  expect(screen.queryByText('Fizz')).toBeNull();
  await check(user, 'Sour');
});

it.each(['replacement', 'exit'])(
  'keeps the usable recipe when an older ZIP fails during %s',
  async (mode) => {
    const release = holdReads();
    const zip = (await import('jszip')).default;
    let reject!: () => void;
    const broken = new Promise<never>((_, fail) => {
      reject = () => fail(new Error('Invalid ZIP'));
    });
    const load = vi.spyOn(zip, 'loadAsync').mockReturnValueOnce(broken);
    const check = trackRecipes();
    const user = openPage('', { dashboard: <CocktailsPage /> });
    await user.click(button('Import'));
    drop(new File(['broken'], 'first.zip'));
    await waitFor(() => expect(load).toHaveBeenCalledOnce());
    drop(drink);
    if (mode === 'exit') escape();
    await release(0, recipe('Mai Tai'));
    const stay = await screen.findByRole('button', { name: 'Stay' });
    await act(async () => reject());
    expect(warned()).toBe(true);
    if (mode === 'exit') {
      expect(stay).toHaveFocus();
      await user.click(stay);
    }
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByText('Unable to read ZIP file')).toBeNull();
    await check(user, 'Mai Tai');
  },
);

it('cannot promote a candidate past an existing recipe when a different read fails', async () => {
  const release = holdReads();
  const check = trackRecipes();
  const user = openPage('', { dashboard: <CocktailsPage /> });
  await user.click(button('Import'));
  drop(drink);
  await release(0, recipe('Mai Tai'));
  drop(new File(['{}'], 'bad.json'));
  drop(new File([recipe('Fizz')], 'second.json'));
  await release(2, recipe('Fizz'));
  const stay = button('Stay');
  await release(1, '{}');
  expect(stay).toHaveFocus();
  await user.click(stay);
  expect(screen.queryByText('Invalid JSON file')).toBeNull();
  expect(screen.getByText('Mai Tai')).toBeVisible();
  await check(user, 'Mai Tai');
});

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

async function start(kind: 'bottles' | 'cocktails') {
  const user =
    kind === 'bottles'
      ? openPage('bottles', { bottles: <BottlesPage /> })
      : openPage('', { dashboard: <CocktailsPage /> });
  return uploadImport(user, kind === 'bottles' ? file : drink);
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

it.each(['Emoji 🍋', 'Create', 'Emoji 🍊', 'pending'])(
  'checks actual changes to an ingredient after approving a slow departure (%s)',
  async (mode) => {
    mockApiResponse('post', preview, ingredientPreview);
    const { user, finish } = openWithDelayedPage('', 'units', <CocktailsPage />);
    await user.click(button('Import'));
    await user.upload(getFileInput(), drink);
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await screen.findByLabelText('Custom emoji');
    await user.click(link('Units'));
    await user.click(button('Leave'));
    expect(location.pathname).toBe('/admin/units');
    if (mode === 'pending')
      await act(async () => {
        change(emoji(), '🥝');
      });
    else
      await act(async () => {
        fireEvent.click(button(mode));
      });
    if (mode === 'Emoji 🍋' || mode === 'Create') {
      await finish();
      await screen.findByText('Unit list');
      expect(warned()).toBe(false);
      return;
    }
    await waitFor(() => expect(location.pathname).toBe('/admin'));
    await finish();
    if (mode === 'pending') expect(emoji()).toHaveValue('🥝');
    else expect(button('Emoji 🍊')).toHaveAttribute('aria-pressed', 'true');
  },
);

it('keeps an explicit Create on a bottle even when the suggestion was Create', async () => {
  mockApiResponse('post', preview, {
    ...emptyPreview,
    bottles: [{ ref: buildBottleRef({ name: 'Reserva' }), existingMatch: null, status: 'missing' }],
  });
  const { user, finish } = openWithDelayedPage('', 'units', <CocktailsPage />);
  await uploadImport(user, drink);
  await user.click(button('Next'));
  const create = await screen.findByRole('button', { name: 'Create' });
  expect(create).toHaveAttribute('aria-pressed', 'true');
  await user.click(link('Units'));
  await user.click(button('Leave'));
  await act(async () => {
    fireEvent.click(create);
  });
  await waitFor(() => expect(location.pathname).toBe('/admin'));
  await finish();
  expect(create).toBeVisible();
  expect(warned()).toBe(true);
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
