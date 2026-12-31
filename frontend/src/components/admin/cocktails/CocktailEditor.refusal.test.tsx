import { onlineManager } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import * as forms from 'react-hook-form';
import { Link } from 'react-router-dom';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import i18n from '../../../i18n';
import { bottleDeletions, refreshBottleStock } from '../../../queries/bottles';
import { qk } from '../../../queries/keys';
import { createQueryClient } from '../../../queries/queryClient';
import { storeSessionToken } from '../../../services/sessionToken';
import { axe } from '../../../test/axe';
import {
  buildBottle,
  buildCategory,
  buildCategoryListItem,
  buildCocktailIngredient,
  buildUnit,
} from '../../../test/factories';
import { clearToasts } from '../../../test/feedback';
import { captureRequest, mockApiError, mockApiResponse } from '../../../test/msw/utils';
import { server } from '../../../test/msw/server';
import { act, fireEvent, screen, waitFor, within } from '../../../test/test-utils';
import {
  button,
  change,
  link,
  openPage,
  recipe,
  resumeDraft,
  warned,
} from '../../../test/unsavedChanges';
import type { CocktailDetail, CocktailInput } from '../../../types';
import type { CocktailFormValues } from './cocktailFormSchema';

// Allow spying on the real hook without changing the read-only module namespace.
vi.mock(import('react-hook-form'), async (original) => ({ ...(await original()) }));

afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  clearToasts();
});

const GIN = buildCategory({ id: 1, name: 'Gin' });
const VODKA = buildCategory({ id: 2, name: 'Vodka' });
const seven = buildBottle({ id: 7, name: 'Beefeater', categoryId: 1, category: GIN });
const eight = buildBottle({ id: 8, name: 'Tanqueray', categoryId: 1, category: GIN });
const nine = buildBottle({ id: 9, name: 'Juniper', categoryId: 1, category: GIN });
const allBottles = [seven, eight, nine];

const RECIPE_URL = '/api/cocktails/42';
const REFUSAL = 'Row 1, Preferred bottles: this item no longer exists, choose another one';
const REMOVE = 'Remove this preference';
const missing = (id: number) => `Bottle no. ${id} was not found during the last save attempt`;
const missingEarlier = (id: number) =>
  `Bottle no. ${id} was not found during an earlier save attempt`;
const preference = (line: number, id: number) => ({ line, field: 'preferredBottleIds', id });

/** A category line. The ids of its links never match those of its bottles. */
function line(position: number, ids: number[], quantity = 2) {
  const id = 70 + position;
  return buildCocktailIngredient({
    id,
    cocktailId: 42,
    position,
    quantity,
    unitId: 1,
    sourceType: 'CATEGORY',
    categoryId: 1,
    category: GIN,
    ingredient: null,
    preferredBottles: ids.map((bottleId) => ({
      id: 1000 - bottleId - position,
      cocktailIngredientId: id,
      bottleId,
      bottle: buildBottle({ id: bottleId }),
    })),
  });
}

const drink = (...ingredients: ReturnType<typeof line>[]): CocktailDetail => ({
  ...recipe,
  ingredients,
});

/** Answers each POST and PUT as told, and keeps every recipe sent. */
function recipeWrites() {
  const sent: CocktailInput[] = [];
  let answer: () => Response | Promise<Response> = () => HttpResponse.json(drink());
  const handle = async ({ request }: { request: Request }) => {
    sent.push((await request.json()) as CocktailInput);
    return answer();
  };
  server.use(http.post('/api/cocktails', handle), http.put(RECIPE_URL, handle));
  const refusal = (details: unknown) =>
    HttpResponse.json({ error: 'Unknown reference', details }, { status: 400 });
  /** Answers once the returned function is called. */
  function hold(held: () => Response) {
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    answer = async () => {
      await released;
      return held();
    };
    return release;
  }
  return {
    hold,
    preferences: () =>
      sent.map((body) => body.ingredients?.map((row) => row.preferredBottleIds ?? null)),
    last: () => sent.at(-1),
    refuse(details: unknown) {
      answer = () => refusal(details);
    },
    holdRefusal: (details: unknown) => hold(() => refusal(details)),
    lose() {
      answer = () => HttpResponse.error();
    },
    fail(status: number) {
      answer = () => HttpResponse.json({ error: 'Busy' }, { status });
    },
    accept(saved: CocktailDetail) {
      answer = () => HttpResponse.json(saved);
    },
  };
}

type User = ReturnType<typeof openPage>;

const rows = () =>
  screen.queryAllByRole('combobox', { name: 'Source' }).map((source) => source.closest('li')!);
const row = (index: number) => within(rows()[index]!);
const box = (index: number, name: string) => row(index).queryByRole('checkbox', { name });
const removeButtons = (index: number) => row(index).queryAllByRole('button', { name: REMOVE });

/** TanStack Query tells its observers in a later task. */
const rendered = () => new Promise((resolve) => setTimeout(resolve));

async function open(initial?: CocktailDetail) {
  const watch = vi.spyOn(forms, 'useWatch');
  const queryClient = createQueryClient();
  mockApiResponse('get', '/api/bottles', allBottles);
  mockApiResponse('get', '/api/categories', [
    buildCategoryListItem(GIN),
    buildCategoryListItem(VODKA),
  ]);
  mockApiResponse('get', '/api/units', [buildUnit({ id: 1, abbreviation: 'cl' })]);
  const writes = recipeWrites();
  const user = openPage(initial ? 'cocktails/42' : 'cocktails/new', {
    queryClient,
    drink: initial,
    list: (
      <>
        <p>Recipe list</p>
        <Link to="/admin/cocktails/42">Edit recipe</Link>
        <Link to="/admin/cocktails/43">Edit another recipe</Link>
      </>
    ),
  });
  await screen.findByRole('textbox', { name: /^(Name|Nom)/ });
  const draft = () =>
    watch.mock.results
      .map(({ value }) => value as unknown)
      .reverse()
      .find(
        (value): value is CocktailFormValues =>
          !!value && typeof value === 'object' && 'ingredients' in value,
      )!;
  return {
    user,
    queryClient,
    writes,
    draft: () => structuredClone(draft()),
    preferences: () => draft().ingredients.map((item) => item.preferredBottleIds),
    save: () => user.click(button('Save')),
    /** The stock is read again: these bottles are all it holds. */
    async readStock(...bottles: typeof allBottles) {
      mockApiResponse('get', '/api/bottles', bottles);
      await act(async () => {
        await refreshBottleStock(queryClient);
        await rendered();
      });
    },
    /** The recipe is read again, as after a reconnection. */
    async readRecipe(detail: CocktailDetail) {
      mockApiResponse('get', RECIPE_URL, detail);
      await act(async () => {
        await queryClient.refetchQueries({ queryKey: qk.cocktail(42) });
        await rendered();
      });
    },
  };
}

type Page = Awaited<ReturnType<typeof open>>;

async function addLine(user: User, names: string[]) {
  await user.click(button('+ Add a line'));
  const index = rows().length - 1;
  await user.selectOptions(row(index).getByRole('combobox', { name: 'Source' }), 'CATEGORY');
  await user.selectOptions(row(index).getByRole('combobox', { name: 'Category' }), '1');
  change(row(index).getByRole('spinbutton', { name: 'Qty' }), '2');
  for (const name of names) await user.click(box(index, name)!);
}

/** Opens a recipe whose lines prefer these bottles, typed in for a creation. */
async function openLines(mode: 'creation' | 'edition', ...lines: number[][]) {
  if (mode === 'edition') return open(drink(...lines.map((ids, index) => line(index, ids))));
  const page = await open();
  change(screen.getByRole('textbox', { name: /Name/ }), 'Spritz');
  for (const ids of lines) {
    const names = ids.map((id) => allBottles.find((bottle) => bottle.id === id)!.name);
    await addLine(page.user, names);
  }
  return page;
}

/** Clicks Save and lets the test act before the refusal arrives. */
async function duringRefusal(
  { writes, save }: Page,
  details: unknown,
  meanwhile: () => Promise<unknown>,
) {
  const release = writes.holdRefusal(details);
  const before = writes.preferences().length;
  await save();
  await waitFor(() => expect(writes.preferences()).toHaveLength(before + 1));
  await meanwhile();
  release();
  await settled();
}

async function settled() {
  await screen.findAllByText(/no longer exists|Unknown reference/);
  await waitFor(() => expect(button('Save')).toBeEnabled());
}

function expectNoMark() {
  expect(screen.queryByText(/Bottle no\. \d+ was not found/)).toBeNull();
  expect(screen.queryByRole('button', { name: REMOVE })).toBeNull();
}

/** Failures that name no preferred bottle. */
const FAILURES: { failure: string; fail: (writes: Page['writes']) => void }[] = [
  { failure: 'lost', fail: (writes) => writes.lose() },
  { failure: 'refused with a 429', fail: (writes) => writes.fail(429) },
  {
    failure: 'refused for a unit',
    fail: (writes) => writes.refuse([{ line: 0, field: 'unitId', id: 1 }]),
  },
];

/** Saves by hand and waits for the failure the test has set. */
async function saveInVain({ user, writes }: Page, name = 'Save') {
  const before = writes.preferences().length;
  await user.click(button(name));
  await waitFor(() => expect(writes.preferences()).toHaveLength(before + 1));
  await waitFor(() => expect(button(name)).toBeEnabled());
}

describe.each(['creation', 'edition'] as const)('a refused preference (%s)', (mode) => {
  it('is removed by hand once its box is gone, then saved by another click only', async () => {
    const page = await openLines(mode, [7, 8, 9]);
    const { user, writes, readStock, preferences, draft } = page;
    change(screen.getByRole('textbox', { name: 'Notes' }), 'Serve cold');
    await readStock(eight, nine);
    expect(box(0, 'Beefeater')).toBeNull();
    // A bottle missing from the stock proves nothing
    expectNoMark();
    writes.refuse([preference(0, 7)]);
    const before = draft();
    await page.save();

    expect(await row(0).findByText(missing(7))).toBeVisible();
    await settled();
    expect(screen.getByText(REFUSAL)).toBeVisible();
    expect(draft()).toEqual(before);
    expect(writes.preferences()).toEqual([[[7, 8, 9]]]);

    await user.click(row(0).getByRole('button', { name: REMOVE }));
    expectNoMark();
    expect(preferences()).toEqual([[8, 9]]);
    expect(draft()).toEqual({
      ...before,
      ingredients: [{ ...before.ingredients[0], preferredBottleIds: [8, 9] }],
    });
    expect(writes.preferences()).toHaveLength(1);

    writes.accept(drink(line(0, [8, 9])));
    await page.save();
    expect(await screen.findByText('Recipe list')).toBeVisible();
    expect(writes.preferences()).toEqual([[[7, 8, 9]], [[8, 9]]]);
    expect(writes.last()).toMatchObject({
      name: 'Spritz',
      notes: 'Serve cold',
      ingredients: [{ categoryId: 1, quantity: 2, unitId: 1 }],
    });
  });

  it('keeps its box as the only control while the stock still lists it', async () => {
    const page = await openLines(mode, [7, 8]);
    const { user, writes, preferences } = page;
    writes.refuse([preference(0, 7)]);
    await page.save();

    expect(await row(0).findByText(missing(7))).toBeVisible();
    expect(removeButtons(0)).toEqual([]);
    expect(box(0, 'Beefeater')).toBeChecked();
    expect(box(0, 'Beefeater')).toHaveAccessibleDescription(missing(7));
    expect(box(0, 'Tanqueray')).not.toHaveAccessibleDescription();
    await user.click(box(0, 'Beefeater')!);
    expectNoMark();
    expect(preferences()).toEqual([[8]]);
    expect(writes.preferences()).toHaveLength(1);
  });

  it('removes one choice of one line among several refusals', async () => {
    const page = await openLines(mode, [7, 8, 9], [9, 7]);
    const { user, writes, readStock, preferences } = page;
    await readStock(eight);
    // An unknown unit first: the notification names it, the lines still show their bottles
    writes.refuse([
      { line: 1, field: 'unitId', id: 7 },
      preference(0, 7),
      preference(0, 9),
      preference(1, 7),
      'malformed',
      preference(5, 8),
    ]);
    await page.save();

    expect(
      await screen.findByText('Row 2, Unit: this item no longer exists, choose another one'),
    ).toBeVisible();
    expect(row(0).getByText(missing(7))).toBeVisible();
    expect(row(0).getByText(missing(9))).toBeVisible();
    expect(row(1).getByText(missing(7))).toBeVisible();
    expect(row(1).queryByText(missing(9))).toBeNull();
    expect(removeButtons(0)).toHaveLength(2);
    expect(removeButtons(1)).toHaveLength(1);
    expect(removeButtons(0).map((element) => element.getAttribute('aria-describedby'))).toEqual([
      row(0).getByText(missing(7)).id,
      row(0).getByText(missing(9)).id,
    ]);

    await user.click(removeButtons(0)[0]!);
    expect(preferences()).toEqual([
      [8, 9],
      [9, 7],
    ]);
    expect(row(0).queryByText(missing(7))).toBeNull();
    expect(row(0).getByText(missing(9))).toBeVisible();
    expect(row(1).getByText(missing(7))).toBeVisible();
    expect(writes.preferences()).toHaveLength(1);
  });
});

// The message speaks of the last attempt: it comes back with the preference, whatever the stock.
describe.each([
  { language: 'en', text: missing(7), remove: REMOVE },
  {
    language: 'fr',
    text: 'Bouteille n° 7 introuvable lors du dernier enregistrement',
    remove: 'Retirer cette préférence',
  },
])('a refused preference ticked again ($language)', ({ language, text, remove }) => {
  it.each([
    { mode: 'creation', control: 'box' },
    { mode: 'creation', control: 'button' },
    { mode: 'edition', control: 'box' },
    { mode: 'edition', control: 'button' },
  ] as const)('shows the last attempt again ($mode, removed by $control)', async (example) => {
    const page = await openLines(example.mode, [7, 8], [9, 7]);
    page.writes.refuse([preference(0, 7)]);
    await page.save();
    await settled();
    clearToasts();
    await act(async () => void (await i18n.changeLanguage(language)));
    const before = page.draft();
    expect(row(0).getByText(text)).toBeVisible();

    if (example.control === 'button') {
      await page.readStock(eight, nine);
      await page.user.click(row(0).getByRole('button', { name: remove }));
      await page.readStock(...allBottles);
    } else await page.user.click(box(0, 'Beefeater')!);
    expect(page.preferences()).toEqual([[8], [9, 7]]);
    expect(screen.queryByText(text)).toBeNull();
    expect(box(0, 'Beefeater')).not.toBeChecked();
    expect(box(0, 'Beefeater')).not.toHaveAccessibleDescription();

    await page.user.click(box(0, 'Beefeater')!);
    expect(box(0, 'Beefeater')).toBeChecked();
    expect(box(0, 'Beefeater')).toHaveAccessibleDescription(text);
    expect(screen.getAllByText(text)).toEqual([row(0).getByText(text)]);
    expect(screen.queryByRole('button', { name: remove })).toBeNull();
    expect(box(1, 'Beefeater')).not.toHaveAccessibleDescription();
    expect(page.draft()).toEqual({
      ...before,
      ingredients: [
        { ...before.ingredients[0], preferredBottleIds: [8, 7] },
        before.ingredients[1],
      ],
    });
    expect(screen.queryByRole('alert')).toBeEmptyDOMElement();
    expect(page.writes.preferences()).toEqual([
      [
        [7, 8],
        [9, 7],
      ],
    ]);
  });
});

describe.each(['creation', 'edition'] as const)('a later save that fails (%s)', (mode) => {
  describe.each(FAILURES)('$failure', ({ fail }) => {
    it.each(['shown', 'gone'])('refers to an earlier attempt, box %s', async (state) => {
      const page = await openLines(mode, [7, 8, 9], [9, 7]);
      const { user, writes, preferences, draft } = page;
      if (state === 'gone') await page.readStock(eight, nine);
      writes.refuse([preference(0, 7)]);
      await saveInVain(page);
      expect(row(0).getByText(missing(7))).toBeVisible();
      const before = draft();

      fail(writes);
      await saveInVain(page);
      expect(screen.getAllByText(/Bottle no\. \d+ was not found/)).toEqual([
        row(0).getByText(missingEarlier(7)),
      ]);
      expect(draft()).toEqual(before);
      const control = state === 'gone' ? removeButtons(0)[0]! : box(0, 'Beefeater')!;
      expect(removeButtons(0)).toHaveLength(state === 'gone' ? 1 : 0);
      expect(control).toHaveAccessibleDescription(missingEarlier(7));

      await user.click(control);
      expectNoMark();
      expect(preferences()).toEqual([
        [8, 9],
        [9, 7],
      ]);
      expect(writes.preferences()).toHaveLength(2);

      writes.accept(drink(line(0, [8, 9]), line(1, [9, 7])));
      await page.save();
      expect(await screen.findByText('Recipe list')).toBeVisible();
      expect(writes.preferences()).toEqual([
        [
          [7, 8, 9],
          [9, 7],
        ],
        [
          [7, 8, 9],
          [9, 7],
        ],
        [
          [8, 9],
          [9, 7],
        ],
      ]);
      expect(writes.last()).toMatchObject({
        name: 'Spritz',
        ingredients: [
          { categoryId: 1, quantity: 2, unitId: 1 },
          { categoryId: 1, quantity: 2, unitId: 1 },
        ],
      });
    });
  });

  it.each([
    { language: 'en', save: 'Save', last: missing(7), earlier: missingEarlier(7), remove: REMOVE },
    {
      language: 'fr',
      save: 'Enregistrer',
      last: 'Bouteille n° 7 introuvable lors du dernier enregistrement',
      earlier: 'Bouteille n° 7 introuvable lors d’un essai précédent',
      remove: 'Retirer cette préférence',
    },
  ])(
    'speaks of the last attempt again once refused again ($language)',
    async ({ language, save, last, earlier, remove }) => {
      const page = await openLines(mode, [7, 8]);
      await page.readStock(eight, nine);
      await act(async () => void (await i18n.changeLanguage(language)));
      const item = screen.getByRole('checkbox', { name: 'Tanqueray' }).closest('li')!;
      const region = within(item).getByRole('status');
      const expectOnly = (text: string) => {
        expect(region.querySelectorAll('p')).toHaveLength(1);
        expect(within(region).getByText(text)).toBeVisible();
        const control = within(region).getByRole('button', { name: remove });
        expect(control).toHaveAccessibleDescription(text);
      };
      const refuseSeven = () => page.writes.refuse([preference(0, 7)]);

      refuseSeven();
      await saveInVain(page, save);
      expectOnly(last);
      page.writes.lose();
      await saveInVain(page, save);
      expectOnly(earlier);
      page.writes.fail(429);
      await saveInVain(page, save);
      expectOnly(earlier);
      expect(await axe(item.parentElement!)).toHaveNoViolations();
      refuseSeven();
      await saveInVain(page, save);
      expectOnly(last);
      expect(page.preferences()).toEqual([[7, 8]]);
      expect(page.writes.preferences()).toEqual(Array(4).fill([[7, 8]]));
    },
  );

  it('dates each preference of each line on its own', async () => {
    const page = await openLines(mode, [7, 8, 9], [9, 7]);
    const marks = () =>
      [0, 1]
        .map((index) => within(rows()[index]!).getByRole('status'))
        .map((region) => [...region.querySelectorAll('p')].map((item) => item.textContent));
    await page.readStock(eight);
    page.writes.refuse([preference(0, 7), preference(0, 9), preference(1, 7)]);
    await saveInVain(page);
    expect(marks()).toEqual([[missing(7), missing(9)], [missing(7)]]);

    page.writes.refuse([{ line: 1, field: 'unitId', id: 1 }, preference(0, 9)]);
    await saveInVain(page);
    expect(marks()).toEqual([[missingEarlier(7), missing(9)], [missingEarlier(7)]]);

    // Named for the first time on the second line
    page.writes.refuse([preference(1, 9), preference(0, 7)]);
    await saveInVain(page);
    expect(marks()).toEqual([
      [missing(7), missingEarlier(9)],
      [missing(9), missingEarlier(7)],
    ]);

    await page.user.click(removeButtons(0)[1]!);
    expect(marks()).toEqual([[missing(7)], [missing(9), missingEarlier(7)]]);
    expect(page.preferences()).toEqual([
      [7, 8],
      [9, 7],
    ]);
    expect(page.writes.preferences()).toHaveLength(3);
  });
});

describe('which attempt a refused preference refers to', () => {
  async function refusedOnce(...lines: number[][]) {
    const page = await openLines('edition', ...(lines.length ? lines : [[7, 8]]));
    page.writes.refuse([preference(0, 7)]);
    await saveInVain(page);
    expect(row(0).getByText(missing(7))).toBeVisible();
    return page;
  }

  it('stays the same until a save is sent and answered', async () => {
    const page = await refusedOnce();
    const name = screen.getByRole('textbox', { name: /Name/ });
    change(name, '');
    await page.save();
    await waitFor(() => expect(name).toHaveAccessibleDescription());
    expect(page.writes.preferences()).toHaveLength(1);
    expect(row(0).getByText(missing(7))).toBeVisible();

    change(name, 'Spritz');
    await duringRefusal(page, [{ line: 0, field: 'unitId', id: 1 }], async () => {
      expect(row(0).getByText(missing(7))).toBeVisible();
    });
    expect(row(0).getByText(missingEarlier(7))).toBeVisible();
  });

  it('stays the earlier one when the box is unticked, then ticked again', async () => {
    const page = await refusedOnce();
    page.writes.lose();
    await saveInVain(page);
    await page.user.click(box(0, 'Beefeater')!);
    expectNoMark();
    // Saved without it: this failure says nothing of the bottle either
    await saveInVain(page);
    expectNoMark();
    await page.user.click(box(0, 'Beefeater')!);
    expect(row(0).getByText(missingEarlier(7))).toBeVisible();
    expect(box(0, 'Beefeater')).toHaveAccessibleDescription(missingEarlier(7));
    expect(page.writes.preferences()).toEqual([[[7, 8]], [[7, 8]], [[8]]]);
  });

  it('is the last one for a box unticked while it is refused again', async () => {
    const page = await refusedOnce();
    await duringRefusal(page, [preference(0, 7)], () => page.user.click(box(0, 'Beefeater')!));
    expectNoMark();
    expect(page.preferences()).toEqual([[8]]);
    await page.user.click(box(0, 'Beefeater')!);
    expect(row(0).getByText(missing(7))).toBeVisible();
    expect(page.writes.preferences()).toHaveLength(2);
  });

  it.each(FAILURES)('never moves to another line when a save is $failure', async ({ fail }) => {
    const page = await refusedOnce([7, 8], [7, 8]);
    await page.user.click(row(0).getByRole('button', { name: 'Delete' }));
    await addLine(page.user, ['Beefeater', 'Tanqueray']);
    fail(page.writes);
    await saveInVain(page);
    expectNoMark();
    expect(page.preferences()).toEqual([
      [7, 8],
      [7, 8],
    ]);
  });

  it.each(['before the save', 'before its answer'])(
    'is forgotten when another login starts %s',
    async (moment) => {
      const page = await refusedOnce();
      const login = async () => localStorage.setItem('token', 'replacement');
      if (moment === 'before the save') {
        await login();
        page.writes.fail(429);
        await saveInVain(page);
      } else await duringRefusal(page, [preference(0, 7)], login);
      expectNoMark();
      expect(page.preferences()).toEqual([[7, 8]]);
    },
  );

  it('is forgotten after a successful save', async () => {
    const page = await refusedOnce();
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.put(RECIPE_URL, async () => {
        await released;
        return HttpResponse.json(drink(line(0, [7, 8])));
      }),
    );
    await page.save();
    // A newer edit keeps the editor open
    change(screen.getByRole('textbox', { name: 'Notes' }), 'Later');
    release();
    await waitFor(() => expect(button('Save')).toBeEnabled());
    expectNoMark();

    server.use(http.put(RECIPE_URL, () => HttpResponse.json({ error: 'Busy' }, { status: 429 })));
    clearToasts();
    await page.save();
    await screen.findByText('Busy');
    expectNoMark();
    expect(page.preferences()).toEqual([[7, 8]]);
  });
});

describe('the session changes in another tab', () => {
  const SESSION_CHANGES = ['another login', 'a sign-out'] as const;
  const ATTEMPTS = ['last', 'earlier'] as const;

  /** The other tab writes to the storage they share, then the browser tells this one. */
  function changeSession(change: (typeof SESSION_CHANGES)[number] = 'another login') {
    if (change === 'a sign-out') localStorage.removeItem('token');
    else localStorage.setItem('token', 'replacement');
    fireEvent(window, new StorageEvent('storage', { key: 'token' }));
  }

  /** Has these bottles of the first line refused, then loses another save if asked to. */
  async function refusedIn(page: Page, attempt: (typeof ATTEMPTS)[number], ...ids: number[]) {
    page.writes.refuse(ids.map((id) => preference(0, id)));
    await saveInVain(page);
    if (attempt === 'earlier') {
      page.writes.lose();
      await saveInVain(page);
    }
    const text = attempt === 'last' ? missing : missingEarlier;
    ids.forEach((id) => expect(row(0).getByText(text(id))).toBeVisible());
  }

  describe.each(['creation', 'edition'] as const)('%s', (mode) => {
    it.each(SESSION_CHANGES.flatMap((change) => ATTEMPTS.map((attempt) => ({ change, attempt }))))(
      'drops the marks of the $attempt attempt at once, and nothing else, after $change',
      async ({ change: sessionChange, attempt }) => {
        const page = await openLines(mode, [7, 8, 9], [9, 7]);
        const notes = screen.getByRole('textbox', { name: 'Notes' });
        change(notes, 'Serve cold');
        await page.readStock(eight, nine);
        // One without a box, one with it
        await refusedIn(page, attempt, 7, 8);
        expect(removeButtons(0)).toHaveLength(1);
        const before = page.draft();
        const requests = vi.spyOn(globalThis, 'fetch');

        changeSession(sessionChange);
        expectNoMark();
        expect(box(0, 'Tanqueray')).toBeChecked();
        expect(box(0, 'Tanqueray')).not.toHaveAccessibleDescription();
        await act(rendered);
        expect(page.draft()).toEqual(before);
        expect(page.preferences()).toEqual([
          [7, 8, 9],
          [9, 7],
        ]);
        expect(notes).toHaveValue('Serve cold');
        expect(warned()).toBe(true);
        expect(requests).not.toHaveBeenCalled();
      },
    );
  });

  it.each(ATTEMPTS)('drops the %s mark hidden by an unticked box', async (attempt) => {
    const page = await openLines('edition', [7, 8]);
    await refusedIn(page, attempt, 7);
    await page.user.click(box(0, 'Beefeater')!);
    changeSession();
    await page.user.click(box(0, 'Beefeater')!);
    expect(box(0, 'Beefeater')).toBeChecked();
    expect(box(0, 'Beefeater')).not.toHaveAccessibleDescription();
    expectNoMark();
  });

  it('shows a refusal of the new session only, dated from its own saves', async () => {
    const page = await openLines('edition', [7, 8, 9]);
    await page.readStock(eight, nine);
    await refusedIn(page, 'last', 7, 9);
    changeSession();
    page.writes.fail(429);
    await saveInVain(page);
    expectNoMark();

    page.writes.refuse([preference(0, 7)]);
    await saveInVain(page);
    expect(row(0).getByText(missing(7))).toBeVisible();
    expect(screen.getAllByText(/Bottle no\. \d+ was not found/)).toHaveLength(1);
    // Told again of a session already known
    fireEvent(window, new StorageEvent('storage', { key: 'token' }));
    expect(row(0).getByText(missing(7))).toBeVisible();
    page.writes.lose();
    await saveInVain(page);
    expect(row(0).getByText(missingEarlier(7))).toBeVisible();
    expect(page.preferences()).toEqual([[7, 8, 9]]);
  });

  it.each(['refused', 'lost'])('ignores a save of the old session %s after it', async (outcome) => {
    const page = await openLines('edition', [7, 8]);
    await refusedIn(page, 'last', 7);
    if (outcome === 'refused')
      await duringRefusal(page, [preference(0, 7)], async () => changeSession());
    else {
      let lose!: () => void;
      const lost = new Promise<void>((resolve) => {
        lose = resolve;
      });
      server.use(
        http.put(RECIPE_URL, async () => {
          await lost;
          return HttpResponse.error();
        }),
      );
      await page.save();
      changeSession();
      expectNoMark();
      lose();
      await waitFor(() => expect(button('Save')).toBeEnabled());
    }
    expectNoMark();
    expect(page.preferences()).toEqual([[7, 8]]);

    server.use(
      http.put(RECIPE_URL, () =>
        HttpResponse.json(
          { error: 'Unknown reference', details: [preference(0, 7)] },
          { status: 400 },
        ),
      ),
    );
    await page.save();
    expect(await row(0).findByText(missing(7))).toBeVisible();
  });

  it('keeps the mark when the session is the same', async () => {
    const page = await openLines('edition', [7, 8]);
    await refusedIn(page, 'last', 7);
    localStorage.setItem('language', 'en');
    fireEvent(window, new StorageEvent('storage', { key: 'language' }));
    expect(row(0).getByText(missing(7))).toBeVisible();
    storeSessionToken('rotated');
    fireEvent(window, new StorageEvent('storage', { key: 'token' }));
    expect(row(0).getByText(missing(7))).toBeVisible();
  });

  it('stops listening once the editor is left', async () => {
    const listeners = new Set<unknown>();
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(
      (...args: Parameters<typeof window.addEventListener>) => {
        if (args[0] === 'storage') listeners.add(args[1]);
        add(...args);
      },
    );
    vi.spyOn(window, 'removeEventListener').mockImplementation(
      (...args: Parameters<typeof window.removeEventListener>) => {
        if (args[0] === 'storage') listeners.delete(args[1]);
        remove(...args);
      },
    );
    const page = await openLines('edition', [7, 8]);
    await refusedIn(page, 'last', 7);
    // One for the whole editor, however many renders
    expect(listeners.size).toBe(1);
    await page.user.click(link('Cocktails'));
    expect(await screen.findByText('Recipe list')).toBeVisible();
    expect(listeners.size).toBe(0);
  });

  describe('with the focus on the removal button', () => {
    it.each([
      { target: 'Juniper', stock: [eight, nine], ids: [7, 8, 9] },
      { target: 'Unit', stock: [], ids: [7, 9] },
    ])('moves it to $target, on the same line', async ({ target, stock, ids }) => {
      const page = await openLines('edition', ids, [8, 9]);
      await page.readStock(...stock);
      await refusedIn(page, 'last', 7);
      act(() => removeButtons(0)[0]!.focus());
      changeSession();
      expectNoMark();
      expect(
        target === 'Unit' ? row(0).getByRole('combobox', { name: target }) : box(0, target),
      ).toHaveFocus();
      expect(page.preferences()).toEqual([ids, [8, 9]]);
    });
  });

  it('leaves the focus on any other control', async () => {
    const page = await openLines('edition', [7, 8], [8, 9]);
    await page.readStock(eight, nine);
    await refusedIn(page, 'last', 7, 8);
    const controls = [
      screen.getByRole('textbox', { name: 'Notes' }),
      box(0, 'Tanqueray')!,
      row(1).getByRole('spinbutton', { name: 'Qty' }),
    ];
    for (const [index, control] of controls.entries()) {
      act(() => control.focus());
      localStorage.setItem('token', `replacement-${index}`);
      fireEvent(window, new StorageEvent('storage', { key: 'token' }));
      expectNoMark();
      expect(control).toHaveFocus();
      page.writes.refuse([preference(0, 7), preference(0, 8)]);
      await saveInVain(page);
      expect(removeButtons(0)).toHaveLength(1);
    }
  });
});

describe('the lines change while the recipe is being saved', () => {
  it('follows the line when an identical one before it is removed', async () => {
    const page = await openLines('edition', [7, 8], [7, 8]);
    await page.readStock(eight, nine);
    await duringRefusal(page, [preference(1, 7)], async () => {
      await page.user.click(row(0).getByRole('button', { name: 'Delete' }));
      change(row(0).getByRole('spinbutton', { name: 'Qty' }), '5');
      change(screen.getByRole('textbox', { name: 'Notes' }), 'Later');
    });

    expect(row(0).getByText(missing(7))).toBeVisible();
    await page.user.click(row(0).getByRole('button', { name: REMOVE }));
    expect(page.draft()).toMatchObject({
      notes: 'Later',
      ingredients: [{ preferredBottleIds: [8], quantity: 5 }],
    });
    expect(page.writes.preferences()).toHaveLength(1);
  });

  it('never marks a new line that prefers the same bottle', async () => {
    const page = await openLines('edition', [7, 8]);
    await duringRefusal(page, [preference(0, 7)], () => addLine(page.user, ['Beefeater']));

    expect(row(0).getByText(missing(7))).toBeVisible();
    expect(row(1).queryByText(missing(7))).toBeNull();
    await page.readStock(eight, nine);
    expect(removeButtons(1)).toEqual([]);
    await page.user.click(row(0).getByRole('button', { name: REMOVE }));
    expect(page.preferences()).toEqual([[8], [7]]);
  });

  it('never marks an identical line typed in place of the one sent', async () => {
    const page = await openLines('edition', [7, 8]);
    await duringRefusal(page, [preference(0, 7)], async () => {
      await page.user.click(row(0).getByRole('button', { name: 'Delete' }));
      await addLine(page.user, ['Beefeater', 'Tanqueray']);
    });
    expectNoMark();
    expect(page.preferences()).toEqual([[7, 8]]);
  });

  it.each<[string, (page: Page) => Promise<unknown>, number[]]>([
    ['the preference is unticked', ({ user }) => user.click(box(0, 'Beefeater')!), [8]],
    [
      'the category changes',
      ({ user }) =>
        user.selectOptions(row(0).getByRole('combobox', { name: 'Category' }), VODKA.name),
      [],
    ],
    [
      'the source changes',
      ({ user }) =>
        user.selectOptions(row(0).getByRole('combobox', { name: 'Source' }), 'INGREDIENT'),
      [],
    ],
  ])('says nothing when %s', async (_case, edit, ids) => {
    const page = await openLines('edition', [7, 8]);
    await duringRefusal(page, [preference(0, 7)], () => edit(page));
    expectNoMark();
    expect(page.preferences()).toEqual([ids]);
    expect(screen.queryByText(/was removed from your draft/)).toBeNull();
  });

  it('knows the lines of the click when the request waits for the network', async () => {
    const page = await openLines('edition', [8], [7, 9]);
    await page.readStock(eight, nine);
    page.writes.refuse([preference(1, 7)]);
    act(() => onlineManager.setOnline(false));
    await page.save();
    await page.user.click(row(0).getByRole('button', { name: 'Delete' }));
    expect(page.writes.preferences()).toEqual([]);
    act(() => onlineManager.setOnline(true));
    await settled();
    expect(page.writes.preferences()).toEqual([[[8], [7, 9]]]);
    expect(row(0).getByText(missing(7))).toBeVisible();
  });
});

describe('an outdated refusal', () => {
  it.each(['another login', 'a sign-out'])('is not tied to a line after %s', async (change) => {
    const page = await openLines('edition', [7, 8]);
    await page.readStock(eight, nine);
    await duringRefusal(page, [preference(0, 7)], async () => {
      if (change === 'a sign-out') localStorage.removeItem('token');
      else localStorage.setItem('token', 'replacement');
    });
    expectNoMark();
    expect(page.preferences()).toEqual([[7, 8]]);
    expect(page.writes.preferences()).toHaveLength(1);
  });

  it('still shows after the token of the same login is renewed', async () => {
    const page = await openLines('edition', [7, 8]);
    await duringRefusal(page, [preference(0, 7)], async () => storeSessionToken('rotated'));
    expect(row(0).getByText(missing(7))).toBeVisible();
  });

  it('leaves an editor opened again untouched', async () => {
    const page = await openLines('edition', [7, 8]);
    const release = page.writes.holdRefusal([preference(0, 7)]);
    change(screen.getByRole('textbox', { name: 'Notes' }), 'Later');
    await page.save();
    await waitFor(() => expect(page.writes.preferences()).toHaveLength(1));
    await page.user.click(link('Cocktails'));
    await page.user.click(button('Leave'));
    await page.user.click(await screen.findByRole('link', { name: 'Edit recipe' }));
    await screen.findByRole('textbox', { name: /Name/ });
    release();
    await screen.findByText(REFUSAL);
    expectNoMark();
    expect(page.preferences()).toEqual([[7, 8]]);
    expect(warned()).toBe(false);
  });

  it('leaves another recipe that prefers the same bottle untouched', async () => {
    const page = await openLines('edition', [7, 8]);
    mockApiResponse('get', '/api/cocktails/43', {
      ...drink(line(0, [7, 9])),
      id: 43,
      name: 'Negroni',
    });
    const otherWrite = captureRequest('put', '/api/cocktails/43');
    const release = page.writes.holdRefusal([preference(0, 7)]);
    change(screen.getByRole('textbox', { name: 'Notes' }), 'Later');
    await page.save();
    await waitFor(() => expect(page.writes.preferences()).toHaveLength(1));
    await page.user.click(link('Cocktails'));
    await page.user.click(button('Leave'));
    await page.user.click(await screen.findByRole('link', { name: 'Edit another recipe' }));
    expect(await screen.findByRole('textbox', { name: /Name/ })).toHaveValue('Negroni');
    await page.readStock(eight, nine);
    const before = page.draft();
    release();
    await screen.findByText(REFUSAL);

    expectNoMark();
    expect(page.draft()).toEqual(before);
    expect(page.preferences()).toEqual([[7, 9]]);
    expect(warned()).toBe(false);
    expect(page.writes.preferences()).toEqual([[[7, 8]]]);
    expect(otherWrite.count()).toBe(0);
  });

  // A recipe saved elsewhere has another version, and leaves the rows as they are (C-102)
  const elsewhere = { ...drink(line(0, [8])), recipeVersion: 'changed-elsewhere' };

  it.each([
    { read: 'the same recipe', detail: drink(line(0, [7, 8])), asks: false },
    { read: 'another recipe', detail: elsewhere, asks: true },
  ])('is tied to its row after $read was read before it', async ({ detail, asks }) => {
    const page = await openLines('edition', [7, 8]);
    await page.user.click(box(0, 'Juniper')!);
    await page.readStock(eight, nine);
    await duringRefusal(page, [preference(0, 7)], () => page.readRecipe(detail));

    // The notification stays, nothing else is touched
    expect(screen.getByText(REFUSAL)).toBeVisible();
    expect(removeButtons(0)).toHaveLength(1);
    expect(page.preferences()).toEqual([[7, 8, 9]]);
    expect(page.writes.preferences()).toEqual([[[7, 8, 9]]]);

    // Another click on Save ties the new refusal to the rows still on screen
    if (asks) await resumeDraft(page.user, 'Keep mine');
    clearToasts();
    page.writes.refuse([preference(0, 7)]);
    await page.save();
    await settled();
    await page.user.click(row(0).getByRole('button', { name: REMOVE }));
    expect(page.preferences()).toEqual([[8, 9]]);
    expect(page.writes.preferences()).toHaveLength(2);
  });

  // The second recipe was read before bottle 7 disappeared: no server saves it afterwards
  const readEarlier = { ...drink(line(0, [7, 8], 5)), recipeVersion: 'read-before-deletion' };

  it.each([
    { still: 'without the bottle', detail: elsewhere, saved: [8], quantity: 2 },
    { still: 'with the bottle', detail: readEarlier, saved: [7, 8], quantity: 5 },
  ])(
    'is dropped when the lines saved elsewhere replace its row, $still',
    async ({ detail, saved, quantity }) => {
      const page = await openLines('edition', [7, 8]);
      const shownQuantity = () => row(0).getByRole('spinbutton', { name: 'Qty' });
      await page.user.click(box(0, 'Juniper')!);
      page.writes.refuse([preference(0, 7)]);
      await page.save();
      expect(await row(0).findByText(missing(7))).toBeVisible();
      await settled();
      await page.readRecipe(detail);
      expect(row(0).getByText(missing(7))).toBeVisible();
      expect(page.preferences()).toEqual([[7, 8, 9]]);
      expect(shownQuantity()).toHaveValue(2);
      await resumeDraft(page.user, 'Take the saved one');
      expectNoMark();
      expect(page.preferences()).toEqual([saved]);
      expect(shownQuantity()).toHaveValue(quantity);
      expect(page.writes.preferences()).toHaveLength(1);

      // Only a new refusal, after another click on Save, marks the row that was taken
      if (!saved.includes(7)) return;
      clearToasts();
      await page.save();
      expect(await row(0).findByText(missing(7))).toBeVisible();
      await settled();
      expect(page.preferences()).toEqual([saved]);
      expect(page.writes.preferences()).toEqual([[[7, 8, 9]], [saved]]);
    },
  );
});

it('can be fixed after the network returns with a newer stock and recipe', async () => {
  const page = await openLines('edition', [7, 8]);
  await page.user.click(box(0, 'Juniper')!);
  mockApiResponse('get', '/api/bottles', [eight, nine]);
  mockApiResponse('get', RECIPE_URL, drink(line(0, [8])));
  for (const queryKey of [qk.bottles, qk.cocktail(42)])
    page.queryClient.getQueryCache().find({ queryKey })!.setState({ dataUpdatedAt: 1 });
  act(() => void window.dispatchEvent(new Event('offline')));
  act(() => void window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(box(0, 'Beefeater')).toBeNull());
  await waitFor(() => expect(page.queryClient.isFetching()).toBe(0));
  expect(page.preferences()).toEqual([[7, 8, 9]]);
  expectNoMark();

  page.writes.refuse([preference(0, 7)]);
  await page.save();
  await settled();
  await page.user.click(row(0).getByRole('button', { name: REMOVE }));
  expect(page.preferences()).toEqual([[8, 9]]);
  expect(page.writes.preferences()).toEqual([[[7, 8, 9]]]);
});

describe('without a refused preference', () => {
  it.each<[string, unknown]>([
    ['no details', undefined],
    ['details of another shape', { line: 0, field: 'preferredBottleIds', id: 7 }],
    ['an entry without a line', [{ field: 'preferredBottleIds', id: 7 }]],
    ['another field', [{ line: 0, field: 'categoryId', id: 7 }]],
    ['a moved bottle', [{ line: 0, categoryId: 1, bottleId: 7 }]],
    ['a bottle the line did not send', [preference(0, 9)]],
  ])('marks nothing for %s', async (_case, details) => {
    const page = await openLines('edition', [7, 8]);
    page.writes.refuse(details);
    await page.save();
    await waitFor(() => expect(page.writes.preferences()).toHaveLength(1));
    await waitFor(() => expect(button('Save')).toBeEnabled());
    expectNoMark();
    expect(page.preferences()).toEqual([[7, 8]]);
  });

  it('marks nothing for an empty or moved bottle, nor a stock that cannot be read', async () => {
    const page = await openLines('edition', [7, 8]);
    await page.readStock(
      { ...seven, remainingPercent: 0 },
      { ...eight, categoryId: 2, category: VODKA },
    );
    expect(box(0, 'Beefeater')).toBeChecked();
    expect(box(0, 'Tanqueray (now in Vodka)')).toBeChecked();
    mockApiError('get', '/api/bottles', 429, 'Busy');
    await act(async () => {
      await page.queryClient.refetchQueries({ queryKey: qk.bottles });
      await rendered();
    });
    expectNoMark();
    expect(page.preferences()).toEqual([[7, 8]]);
    expect(page.writes.preferences()).toEqual([]);
  });

  it.each(FAILURES)('marks nothing when the save is $failure', async ({ fail }) => {
    const page = await openLines('edition', [7, 8]);
    await page.readStock(eight, nine);
    fail(page.writes);
    await saveInVain(page);
    expectNoMark();
    expect(page.preferences()).toEqual([[7, 8]]);
  });
});

describe('a line stored with a defect', () => {
  it.each(['button', 'box'])('can still be saved once the %s removed 7', async (control) => {
    const page = await open(drink(line(0, [7, 8], 0)));
    if (control === 'button') await page.readStock(eight, nine);
    page.writes.refuse([preference(0, 7)]);
    change(screen.getByRole('textbox', { name: /Name/ }), 'Summer');
    await page.save();
    await settled();
    await page.user.click(
      control === 'box' ? box(0, 'Beefeater')! : row(0).getByRole('button', { name: REMOVE }),
    );
    expect(row(0).getByText(/saved incomplete by an earlier version/)).toBeVisible();
    page.writes.accept({ ...drink(line(0, [8], 0)), name: 'Summer' });
    await page.save();
    expect(await screen.findByText('Recipe list')).toBeVisible();
    expect(page.writes.last()).toMatchObject({
      name: 'Summer',
      ingredients: [{ quantity: 0, preferredBottleIds: [8] }],
    });
  });

  describe('unticked while the save is on its way', () => {
    const KEPT = /saved incomplete by an earlier version/;
    const untick = (name: string) => (page: Page) => page.user.click(box(0, name)!);

    /** Renames a recipe whose first line has a quantity of 0, then acts before the answer. */
    async function renamed(meanwhile: (page: Page) => Promise<unknown>, details: unknown) {
      const page = await openAtZero([7, 8]);
      await duringRefusal(page, details, () => meanwhile(page));
      clearToasts();
      return page;
    }

    async function openAtZero(...lines: number[][]) {
      const page = await open(drink(...lines.map((ids, index) => line(index, ids, 0))));
      change(screen.getByRole('textbox', { name: /Name/ }), 'Summer');
      return page;
    }

    async function expectSaved(page: Page, ...ingredients: object[]) {
      const sent = page.writes.preferences().length;
      page.writes.accept({ ...drink(line(0, [8], 0)), name: 'Summer' });
      await page.save();
      expect(await screen.findByText('Recipe list')).toBeVisible();
      expect(page.writes.preferences()).toHaveLength(sent + 1);
      expect(page.writes.last()).toMatchObject({ name: 'Summer', ingredients });
    }

    /** The line is checked like a new one: it needs a quantity, and nothing is sent. */
    async function expectStrict(page: Page, index = 0) {
      const sent = page.writes.preferences().length;
      expect(row(index).queryByText(KEPT)).toBeNull();
      await page.save();
      expect(await row(index).findByText(/Must be greater than 0/)).toBeVisible();
      expect(row(index).getByRole('spinbutton', { name: 'Qty' })).toBeInvalid();
      expect(page.writes.preferences()).toHaveLength(sent);
    }

    it.each(['shown', 'gone'])('keeps its zero once 7 is refused, box %s', async (state) => {
      const page = await renamed(untick('Beefeater'), [preference(0, 7)]);
      if (state === 'gone') await page.readStock(eight, nine);
      else expect(box(0, 'Beefeater')).not.toBeChecked();
      expect(page.preferences()).toEqual([[8]]);
      expectNoMark();
      expect(screen.queryByText(/was removed from your draft/)).toBeNull();
      expect(row(0).getByText(KEPT)).toBeVisible();
      expect(warned()).toBe(true);
      expect(page.writes.preferences()).toEqual([[[7, 8]]]);
      await expectSaved(page, { quantity: 0, preferredBottleIds: [8] });
    });

    it.each([
      { read: 'as it was', ids: [7, 8] },
      { read: 'without 7', ids: [8] },
    ])('keeps its zero after the recipe is read again $read', async ({ ids }) => {
      const page = await renamed(untick('Beefeater'), [preference(0, 7)]);
      await page.readRecipe(drink(line(0, ids, 0)));
      expect(page.preferences()).toEqual([[8]]);
      await expectSaved(page, { quantity: 0, preferredBottleIds: [8] });
    });

    it('keeps its zero for every bottle refused, whatever its number', async () => {
      const page = await openAtZero([9, 7, 8]);
      await duringRefusal(page, [preference(0, 9), preference(0, 7)], async () => {
        await untick('Juniper')(page);
        await untick('Beefeater')(page);
      });
      await expectSaved(page, { quantity: 0, preferredBottleIds: [8] });
    });

    it('keeps its zero when 7 is ticked again, then unticked', async () => {
      const page = await renamed(untick('Beefeater'), [preference(0, 7)]);
      await untick('Beefeater')(page);
      expect(row(0).getByText(missing(7))).toBeVisible();
      await untick('Beefeater')(page);
      await expectSaved(page, { quantity: 0, preferredBottleIds: [8] });
    });

    it('accepts the line again once another change is undone', async () => {
      const page = await renamed(
        async (current) => {
          await untick('Beefeater')(current);
          await untick('Juniper')(current);
        },
        [preference(0, 7)],
      );
      await expectStrict(page);
      await untick('Juniper')(page);
      await expectSaved(page, { quantity: 0, preferredBottleIds: [8] });
    });

    it.each<[string, (page: Page) => Promise<unknown>]>([
      ['another preference is unticked', untick('Tanqueray')],
      ['another preference is ticked', untick('Juniper')],
      [
        'the unit changes',
        ({ user }) => user.selectOptions(row(0).getByRole('combobox', { name: 'Unit' }), ''),
      ],
      [
        'the quantity changes',
        async () => change(row(0).getByRole('spinbutton', { name: 'Qty' }), '-1'),
      ],
    ])('stays strict when %s too', async (_case, edit) => {
      const page = await renamed(
        async (current) => {
          await untick('Beefeater')(current);
          await edit(current);
        },
        [preference(0, 7)],
      );
      await expectStrict(page);
    });

    const refused = (...details: unknown[]) =>
      HttpResponse.json({ error: 'Unknown reference', details }, { status: 400 });
    it.each<[string, () => Response]>([
      ['is lost', () => HttpResponse.error()],
      ['gets a 429', () => HttpResponse.json({ error: 'Busy' }, { status: 429 })],
      ['is refused for a unit', () => refused({ line: 0, field: 'unitId', id: 1 })],
      ['is refused for another bottle', () => refused(preference(0, 8))],
      ['is refused for another line', () => refused(preference(1, 7))],
    ])('stays strict when the save %s, even without 7 in the stock', async (_case, answer) => {
      const page = await openAtZero([7, 8]);
      const release = page.writes.hold(answer);
      await page.save();
      await waitFor(() => expect(page.writes.preferences()).toHaveLength(1));
      await untick('Beefeater')(page);
      release();
      await waitFor(() => expect(button('Save')).toBeEnabled());
      await page.readStock(eight, nine);
      await expectStrict(page);
    });

    it('stays strict for a box unticked before the save', async () => {
      const page = await openAtZero([7, 8]);
      await untick('Beefeater')(page);
      await expectStrict(page);
      expect(page.writes.preferences()).toEqual([]);
    });

    it('stays strict when the refusal reaches another session', async () => {
      const page = await renamed(
        async (current) => {
          await untick('Beefeater')(current);
          localStorage.setItem('token', 'replacement');
        },
        [preference(0, 7)],
      );
      await expectStrict(page);
    });

    it('stays strict on an identical line the server did not name', async () => {
      const page = await openAtZero([7, 8], [7, 8]);
      await duringRefusal(page, [preference(0, 7)], async () => {
        await untick('Beefeater')(page);
        await page.user.click(box(1, 'Beefeater')!);
      });
      expect(row(0).getByText(KEPT)).toBeVisible();
      await expectStrict(page, 1);
      expect(row(0).getByRole('spinbutton', { name: 'Qty' })).toBeValid();
    });

    it('stays strict on a line typed in place of the one sent', async () => {
      const page = await renamed(
        async (current) => {
          await current.user.click(row(0).getByRole('button', { name: 'Delete' }));
          await addLine(current.user, ['Tanqueray']);
          change(row(0).getByRole('spinbutton', { name: 'Qty' }), '0');
        },
        [preference(0, 7)],
      );
      await expectStrict(page);
    });

    it('stays strict for a zero typed on a line that had a quantity', async () => {
      const page = await open(drink(line(0, [7, 8])));
      await duringRefusal(page, [preference(0, 7)], async () => {
        await untick('Beefeater')(page);
        change(row(0).getByRole('spinbutton', { name: 'Qty' }), '0');
      });
      await expectStrict(page);
    });
  });

  it('offers the removal even when the line lost its category', async () => {
    const page = await open(drink({ ...line(0, [7, 8]), categoryId: null, category: null }));
    page.writes.refuse([preference(0, 7)]);
    await page.save();
    await settled();
    await page.user.click(row(0).getByRole('button', { name: REMOVE }));
    expect(page.preferences()).toEqual([[8]]);
    expect(row(0).getByText(/saved incomplete by an earlier version/)).toBeVisible();
  });
});

it('keeps the exit question after the refusal and until the draft is back to the saved recipe', async () => {
  const page = await openLines('edition', [8]);
  await page.user.click(box(0, 'Beefeater')!);
  await page.readStock(eight, nine);
  page.writes.refuse([preference(0, 7)]);
  await page.save();
  await settled();
  expect(warned()).toBe(true);
  await page.user.click(link('Cocktails'));
  await page.user.click(button('Stay'));
  expect(removeButtons(0)).toHaveLength(1);
  await page.user.click(box(0, 'Juniper')!);
  await page.user.click(row(0).getByRole('button', { name: REMOVE }));
  expect(warned()).toBe(true);
  await page.user.click(box(0, 'Juniper')!);
  expect(page.preferences()).toEqual([[8]]);
  expect(warned()).toBe(false);
});

describe('accessibility', () => {
  it.each([
    ['en', 'Save', missing(7), 'Remove this preference'],
    [
      'fr',
      'Enregistrer',
      'Bouteille n° 7 introuvable lors du dernier enregistrement',
      'Retirer cette préférence',
    ],
  ])('announces the bottle and names the control in %s', async (language, save, text, remove) => {
    await i18n.changeLanguage(language);
    const page = await openLines('edition', [7, 8]);
    await page.readStock(eight, nine);
    page.writes.refuse([preference(0, 7)]);
    const item = screen.getByRole('checkbox', { name: 'Tanqueray' }).closest('li')!;
    // Announced only if the region is on the page before its text
    const region = within(item).getByRole('status');
    expect(region).toBeEmptyDOMElement();
    await page.user.click(button(save));
    const message = await within(region).findByText(text);
    const control = within(item).getByRole('button', { name: remove });
    expect(control).toHaveAccessibleDescription(text);
    expect(await axe(item.parentElement!)).toHaveNoViolations();

    // Refused again: the same words are announced again
    await page.user.click(button(save));
    await waitFor(() => expect(message).not.toBeInTheDocument());
    expect(within(region).getByText(text)).toBeVisible();
    expect(control).toBeInTheDocument();
  });

  async function refused(ids: number[], stock: typeof allBottles, missingIds = [7]) {
    const page = await openLines('edition', ids);
    await page.readStock(...stock);
    page.writes.refuse(missingIds.map((id) => preference(0, id)));
    await page.save();
    await settled();
    return page;
  }

  it.each([
    { stock: [eight, nine], ids: [7, 8, 9], missingIds: [7], target: 'Juniper' },
    // Never another removal, which a second press would trigger
    { stock: [eight], ids: [7, 8, 9], missingIds: [7, 9], target: 'Tanqueray' },
    { stock: [], ids: [7, 9], missingIds: [7, 9], target: 'Unit' },
  ])(
    'moves the keyboard focus from the removed control to $target',
    async ({ stock, ids, missingIds, target }) => {
      const page = await refused(ids, stock, missingIds);
      act(() => removeButtons(0)[0]!.focus());
      await page.user.keyboard('{Enter}');
      const expected =
        target === 'Unit' ? row(0).getByRole('combobox', { name: target }) : box(0, target);
      expect(expected).toHaveFocus();
      expect(page.preferences()).toEqual([ids.filter((id) => id !== 7)]);
    },
  );

  // jsdom has no layout: this only checks which controls ask for the margin, not the pixels.
  it('keeps room for the focus outline of the removal buttons alone', async () => {
    await refused([7, 8, 9], [eight], [7, 9]);
    const controls = screen
      .getByRole('textbox', { name: /Name/ })
      .closest('form')!
      .querySelectorAll('button, input, select, textarea');
    const withMargin = [...controls].filter((item) => item.classList.contains('scroll-my-[5px]'));
    expect(removeButtons(0)).toHaveLength(2);
    expect(withMargin).toEqual(removeButtons(0));
  });

  /** What each press of Enter did: its target, whether it repeats, and if the row stopped it. */
  function recordEnter() {
    const presses: { target: EventTarget | null; repeat: boolean; stopped: boolean }[] = [];
    const record = ({ key, target, repeat, defaultPrevented }: KeyboardEvent) => {
      if (key === 'Enter') presses.push({ target, repeat, stopped: defaultPrevented });
    };
    window.addEventListener('keydown', record);
    onTestFinished(() => window.removeEventListener('keydown', record));
    return presses;
  }

  // Chromium submits the form from the box and from the unit alike. user-event only does it from
  // the box, so the cancelled event is what proves the fix for the unit.
  describe.each([
    { target: 'Juniper', stock: [eight, nine], ids: [7, 8, 9], kept: [8, 9] },
    { target: 'Unit', stock: [], ids: [7, 9], kept: [9] },
  ])('Enter on the removal button, focus on $target', ({ target, stock, ids, kept }) => {
    async function focusRemoval() {
      const page = await refused(ids, stock);
      const control = removeButtons(0)[0]!;
      const presses = recordEnter();
      act(() => control.focus());
      const neighbour = () =>
        target === 'Unit' ? row(0).getByRole('combobox', { name: target }) : box(0, target)!;
      return { page, control, presses, neighbour };
    }

    it('removes one preference and sends nothing while the key is held down', async () => {
      const { page, control, presses, neighbour } = await focusRemoval();
      await page.user.keyboard('{Enter>4/}');

      const repeated = { target: neighbour(), repeat: true, stopped: true };
      expect
        .soft(presses)
        .toEqual([
          { target: control, repeat: false, stopped: false },
          repeated,
          repeated,
          repeated,
        ]);
      expect(page.preferences()).toEqual([kept]);
      expect.soft(page.writes.preferences()).toEqual([[ids]]);
      expect(neighbour()).toHaveFocus();
    });

    it('leaves the next press to the form once the key is released', async () => {
      const { page, presses, neighbour } = await focusRemoval();
      await page.user.keyboard('{Enter>2/}');
      expect.soft(page.writes.preferences()).toEqual([[ids]]);
      const sent = page.writes.preferences().length;
      presses.length = 0;
      await page.user.keyboard('{Enter}');
      expect(presses.map(({ stopped }) => stopped)).toEqual([false]);
      if (target === 'Unit') return;
      await waitFor(() => expect(page.writes.preferences()).toHaveLength(sent + 1));
      expect(page.writes.preferences().at(-1)).toEqual([kept]);
      expect(neighbour()).toBeInTheDocument();
    });

    it('still saves with Enter on the Save button', async () => {
      const { page } = await focusRemoval();
      await page.user.keyboard('{Enter}');
      page.writes.accept(drink(line(0, kept)));
      act(() => button('Save').focus());
      await page.user.keyboard('{Enter}');
      expect(await screen.findByText('Recipe list')).toBeVisible();
      expect(page.writes.preferences()).toEqual([[ids], [kept]]);
    });
  });

  it('removes nothing with a key held down since another control', async () => {
    const page = await refused([7, 8], allBottles);
    const presses = recordEnter();
    act(() => box(0, 'Beefeater')!.focus());
    // The stock swaps the box for the button under a key already down
    await page.readStock(eight, nine);
    const control = removeButtons(0)[0]!;
    expect(control).toHaveFocus();
    fireEvent.keyDown(control, { key: 'Enter', repeat: true });
    expect(presses).toEqual([{ target: control, repeat: true, stopped: true }]);
    expect(page.preferences()).toEqual([[7, 8]]);
  });

  it('takes a new press for one, even if the page missed the release', async () => {
    await refused([7, 8], [eight, nine]);
    const presses = recordEnter();
    const notes = screen.getByRole('textbox', { name: 'Notes' });
    fireEvent.keyDown(removeButtons(0)[0]!, { key: 'Enter' });
    // Other keys neither end the press nor get stopped
    fireEvent.keyUp(notes, { key: 'Shift' });
    expect(fireEvent.keyDown(notes, { key: 'a', repeat: true })).toBe(true);
    fireEvent.keyDown(notes, { key: 'Enter', repeat: true });
    fireEvent.keyDown(notes, { key: 'Enter' });
    fireEvent.keyDown(notes, { key: 'Enter', repeat: true });
    expect(presses.map(({ stopped }) => stopped)).toEqual([false, true, false, false]);
  });

  it('leaves Enter alone elsewhere, held down or composing', async () => {
    const page = await refused([7, 8], [eight, nine]);
    const presses = recordEnter();
    const quantity = row(0).getByRole('spinbutton', { name: 'Qty' });
    const notes = screen.getByRole('textbox', { name: 'Notes' });
    fireEvent.keyDown(quantity, { key: 'Enter', repeat: true });
    fireEvent.keyDown(notes, { key: 'Enter', isComposing: true });
    act(() => removeButtons(0)[0]!.focus());
    await page.user.keyboard('{Enter}');
    fireEvent.keyDown(notes, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(notes, { key: 'Enter', repeat: true });
    expect(presses.map(({ stopped }) => stopped)).toEqual([false, false, false, false, false]);
  });

  it('does not move the focus, which could scroll the page, after a click', async () => {
    const page = await refused([7, 8], [eight, nine]);
    const moves = [box(0, 'Tanqueray')!, box(0, 'Juniper')!].map((item) => vi.spyOn(item, 'focus'));
    await page.user.click(removeButtons(0)[0]!);
    expect(page.preferences()).toEqual([[8]]);
    moves.forEach((focus) => expect(focus).not.toHaveBeenCalled());
  });

  it('hands the focus over when the stock replaces the box, then brings it back', async () => {
    const page = await refused([7, 8], allBottles);
    act(() => box(0, 'Beefeater')!.focus());
    await page.readStock(eight, nine);
    expect(box(0, 'Beefeater')).toBeNull();
    expect(removeButtons(0)).toHaveLength(1);
    expect(removeButtons(0)[0]).toHaveFocus();

    await page.readStock(...allBottles);
    expect(removeButtons(0)).toEqual([]);
    expect(box(0, 'Beefeater')).toBeChecked();
    expect(box(0, 'Beefeater')).toHaveFocus();
    expect(page.preferences()).toEqual([[7, 8]]);
  });

  it('moves the focus off the button when this client deletes the bottle', async () => {
    const page = await refused([7, 8], [eight, nine]);
    act(() => removeButtons(0)[0]!.focus());
    act(() => bottleDeletions(page.queryClient).confirm(7));
    expectNoMark();
    expect(page.preferences()).toEqual([[8]]);
    expect(box(0, 'Juniper')).toHaveFocus();
  });

  it('leaves the focus elsewhere when the stock replaces the box', async () => {
    const page = await refused([7, 8], allBottles);
    const name = screen.getByRole('textbox', { name: /Name/ });
    act(() => name.focus());
    await page.readStock(eight, nine);
    expect(removeButtons(0)).toHaveLength(1);
    expect(name).toHaveFocus();
  });
});
