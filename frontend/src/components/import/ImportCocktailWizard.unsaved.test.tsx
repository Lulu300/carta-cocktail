import { expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '../../test/test-utils';
import { button, link, openPage, warned } from '../../test/unsavedChanges';
import { getFileInput } from '../../test/fileInput';
import {
  captureRequest,
  holdApiResponse,
  mockApiError,
  mockApiResponse,
  mockNetworkError,
} from '../../test/msw/utils';
import { buildCategory, buildCocktail } from '../../test/factories';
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
