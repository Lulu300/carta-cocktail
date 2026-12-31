import { onlineManager } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { Link } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../../i18n';
import { useDeleteBottle } from '../../../queries/invalidate';
import { qk } from '../../../queries/keys';
import { createQueryClient } from '../../../queries/queryClient';
import { storeSessionToken } from '../../../services/sessionToken';
import { axe } from '../../../test/axe';
import {
  buildBottle,
  buildCategory,
  buildCategoryListItem,
  buildCocktailIngredient,
  buildIngredientListItem,
  buildUnit,
} from '../../../test/factories';
import { clearToasts } from '../../../test/feedback';
import { getFileInput } from '../../../test/fileInput';
import { server } from '../../../test/msw/server';
import { mockApiResponse } from '../../../test/msw/utils';
import { act, fireEvent, screen, waitFor, within } from '../../../test/test-utils';
import { button, change, link, openPage, recipe, warned } from '../../../test/unsavedChanges';
import type { CocktailDetail, CocktailUpdateInput } from '../../../types';

/**
 * The editor of a recipe that another tab changes (task C-102). The server below keeps the
 * version of the recipe as the real one does: a recipe made from an outdated one is refused.
 */

const GIN = buildCategory({ id: 1, name: 'Gin' });
const UNIT = buildUnit({ id: 1, abbreviation: 'cl' });
const bottles = [7, 8, 9].map((id) =>
  buildBottle({ id, name: `Bottle ${id}`, categoryId: 1, category: GIN }),
);
const URL = '/api/cocktails/42';
const TITLE = 'This recipe was changed elsewhere';
const RESUME = 'Resume with my changes';

function line(preferences: number[], quantity = 2) {
  return buildCocktailIngredient({
    cocktailId: 42,
    position: 0,
    quantity,
    unitId: 1,
    unit: UNIT,
    sourceType: 'CATEGORY',
    categoryId: 1,
    category: GIN,
    ingredient: null,
    preferredBottles: preferences.map((bottleId) => ({
      id: 100 + bottleId,
      cocktailIngredientId: 1,
      bottleId,
      bottle: bottles.find(({ id }) => id === bottleId)!,
    })),
  });
}

interface FakeApi {
  stored: CocktailDetail;
  reads: number;
  /** The recipes that reached the server, with the status answered. */
  writes: { status: number; body: CocktailUpdateInput }[];
  /** Saves the next recipe, but loses its answer. */
  loseNext: boolean;
  failReads: boolean;
  /** Answers the next read instead of the stored recipe. */
  nextRead?: () => CocktailDetail | Promise<CocktailDetail>;
  /** Holds a recipe back before the server handles it. */
  beforeWrite?: () => Promise<void>;
}

let api: FakeApi;
let changes = 0;

/** What another tab saves: the recipe gets another version. Returns what a deletion answers. */
function store(changed: Partial<CocktailDetail>) {
  const { recipeVersion: previousVersion } = api.stored;
  const version = `version-${++changes}`;
  api.stored = { ...api.stored, ...changed, recipeVersion: version };
  return { id: 42, previousVersion, version };
}

function refusal(status: number, reason: string) {
  return HttpResponse.json({ error: `Refused: ${reason}`, details: { reason } }, { status });
}

function write(body: CocktailUpdateInput): Response {
  if (body.recipeVersion === undefined) return refusal(400, 'recipeVersionMissing');
  if (body.recipeVersion !== api.stored.recipeVersion) return refusal(409, 'recipeVersionStale');
  const unknown = body.ingredients?.flatMap((row, index) =>
    (row.preferredBottleIds ?? [])
      .filter((id) => !bottles.some((bottle) => bottle.id === id) || deleted.has(id))
      .map((id) => ({ line: index, field: 'preferredBottleIds', id })),
  );
  if (unknown?.length)
    return HttpResponse.json({ error: 'Unknown reference', details: unknown }, { status: 400 });
  store({
    name: body.name,
    description: body.description ?? null,
    notes: body.notes ?? null,
    tags: Array.isArray(body.tags) ? body.tags.join(',') : (body.tags ?? ''),
    isAvailable: body.isAvailable,
    ingredients: body.ingredients?.map((row) => line(row.preferredBottleIds ?? [], row.quantity)),
    instructions: body.instructions?.map((step, index) => ({
      id: index + 1,
      cocktailId: 42,
      stepNumber: index + 1,
      text: typeof step === 'string' ? step : step.text,
    })),
  });
  return HttpResponse.json(api.stored);
}

const deleted = new Set<number>();

beforeEach(() => {
  deleted.clear();
  api = {
    stored: {
      ...recipe,
      name: 'Spritz',
      description: 'Bitter',
      notes: 'Large glass',
      recipeVersion: `version-${++changes}`,
      ingredients: [line([7, 8])],
    },
    reads: 0,
    writes: [],
    loseNext: false,
    failReads: false,
  };
});

afterEach(async () => {
  onlineManager.setOnline(true);
  clearToasts();
  await i18n.changeLanguage('en');
});

const field = (name: string) => screen.getByRole('textbox', { name });
const nameField = () => screen.getByRole('textbox', { name: /^(Name|Nom)/ });
const alertBox = () => screen.findByRole('group', { name: TITLE });
/** The alert once the saved recipe is read and compared. */
async function comparison() {
  await screen.findByRole('button', { name: RESUME });
  return alertBox();
}
const box = (id: number) => screen.queryByRole('checkbox', { name: `Bottle ${id}` });

/** Opens the editor on the recipe of the server above. */
async function openEditor(path = 'cocktails/42', page?: React.ReactNode) {
  const queryClient = createQueryClient();
  const user = openPage(path, { queryClient, bottles: page });
  mockApiResponse('get', '/api/categories', [buildCategoryListItem({ id: 1, name: 'Gin' })]);
  mockApiResponse('get', '/api/units', [UNIT]);
  mockApiResponse('get', '/api/ingredients', [buildIngredientListItem({ id: 1 })]);
  server.use(
    http.get('/api/bottles', () =>
      HttpResponse.json(bottles.filter((bottle) => !deleted.has(bottle.id))),
    ),
    http.get(URL, async () => {
      api.reads++;
      const { nextRead } = api;
      api.nextRead = undefined;
      if (nextRead) return HttpResponse.json(await nextRead());
      return api.failReads
        ? HttpResponse.json({ error: 'Busy' }, { status: 503 })
        : HttpResponse.json(api.stored);
    }),
    http.put(URL, async ({ request }) => {
      const body = (await request.json()) as CocktailUpdateInput;
      await api.beforeWrite?.();
      const answer = write(body);
      api.writes.push({ status: answer.status, body });
      if (!api.loseNext) return answer;
      api.loseNext = false;
      return HttpResponse.error();
    }),
  );
  if (path === 'cocktails/42') await screen.findByDisplayValue('Spritz');
  const reread = () =>
    act(async () => {
      await queryClient.invalidateQueries({ queryKey: qk.cocktail(42) }).catch(() => undefined);
    });
  return { user, queryClient, reread };
}

const save = (user: Awaited<ReturnType<typeof openEditor>>['user']) => user.click(button('Save'));
const statuses = () => api.writes.map(({ status }) => status);

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open: () => act(async () => open()) };
}

describe('a recipe changed elsewhere since it was read', () => {
  it('should refuse the save, keep the draft and save both changes after a choice', async () => {
    const { user } = await openEditor();
    store({ description: 'Sparkling' });
    change(nameField(), 'Summer');

    await save(user);

    const alert = await comparison();
    expect(statuses()).toEqual([409]);
    expect(within(alert).getByText('Sparkling')).toBeInTheDocument();
    // Nothing of the newer recipe enters the draft on its own
    expect(nameField()).toHaveValue('Summer');
    expect(field('Description')).toHaveValue('Bitter');
    expect(api.stored).toMatchObject({ name: 'Spritz', description: 'Sparkling' });

    await user.click(button(RESUME));

    expect(screen.queryByRole('group', { name: TITLE })).not.toBeInTheDocument();
    expect(nameField()).toHaveValue('Summer');
    expect(field('Description')).toHaveValue('Sparkling');
    expect(button('Save')).toHaveFocus();
    expect(warned()).toBe(true);
    expect(statuses()).toEqual([409]);

    await save(user);

    await screen.findByText('Recipe list');
    expect(statuses()).toEqual([409, 200]);
    expect(api.stored).toMatchObject({
      name: 'Summer',
      description: 'Sparkling',
      notes: 'Large glass',
    });
  });

  it.each([
    ['Keep mine', 'Summer'],
    ['Take the saved one', 'Winter'],
  ])('should ask about a field changed on both sides: %s', async (choice, name) => {
    const { user } = await openEditor();
    store({ name: 'Winter' });
    change(nameField(), 'Summer');
    change(field('Notes'), 'Small glass');
    await save(user);
    const alert = await comparison();
    const group = within(alert).getByRole('group', { name: 'Name' });

    expect(within(group).getByText('Winter')).toBeInTheDocument();
    for (const radio of within(group).getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(button(RESUME)).toBeDisabled();
    await user.click(within(group).getByRole('radio', { name: choice }));
    await user.click(button(RESUME));

    expect(nameField()).toHaveValue(name);
    expect(field('Notes')).toHaveValue('Small glass');
    await save(user);
    await screen.findByText('Recipe list');
    expect(api.stored).toMatchObject({ name, notes: 'Small glass' });
  });

  it('should show the saved lines and steps when both sides changed them', async () => {
    const { user } = await openEditor();
    store({
      ingredients: [line([8], 5)],
      instructions: [{ id: 1, cocktailId: 42, stepNumber: 1, text: 'Stir' }],
    });
    change(screen.getByRole('spinbutton', { name: 'Qty' }), '3');
    await save(user);
    const alert = await comparison();

    const lines = within(alert).getByRole('group', { name: 'Ingredients' });
    expect(lines).toHaveTextContent('5 cl Gin (preferred: Bottle 8)');
    expect(within(alert).getByText('Stir')).toBeInTheDocument();
    await user.click(within(lines).getByRole('radio', { name: 'Take the saved one' }));
    await user.click(button(RESUME));

    expect(screen.getByRole('spinbutton', { name: 'Qty' })).toHaveValue(5);
    expect(box(7)).not.toBeChecked();
    expect(screen.getByDisplayValue('Stir')).toBeInTheDocument();
  });

  it('should drop the draft only on request, and then have nothing to save', async () => {
    const { user } = await openEditor();
    store({ name: 'Winter', isAvailable: false, tags: 'cold' });
    change(nameField(), 'Summer');
    change(field('Notes'), 'Small glass');
    await save(user);
    await comparison();

    await user.click(button('Drop my changes'));

    expect(nameField()).toHaveValue('Winter');
    expect(field('Notes')).toHaveValue('Large glass');
    expect(field('Tags')).toHaveValue('cold');
    expect(warned()).toBe(false);
    expect(statuses()).toEqual([409]);
  });

  it('should tell about a change read in the background without touching the draft', async () => {
    const { user, reread } = await openEditor();
    change(nameField(), 'Summer');
    store({ description: 'Sparkling' });

    await reread();

    await comparison();
    expect(field('Description')).toHaveValue('Bitter');
    // The refusal is certain: Save points at the choice instead of sending the recipe
    await save(user);
    expect(await comparison()).toHaveFocus();
    expect(statuses()).toEqual([]);
  });

  it('should follow the saved recipe while nothing is typed', async () => {
    const { user, reread } = await openEditor();
    store({ description: 'Sparkling' });
    await reread();

    await waitFor(() => expect(field('Description')).toHaveValue('Sparkling'));
    expect(screen.queryByRole('group', { name: TITLE })).not.toBeInTheDocument();
    change(nameField(), 'Summer');
    await save(user);

    await screen.findByText('Recipe list');
    expect(statuses()).toEqual([200]);
    expect(api.stored).toMatchObject({ name: 'Summer', description: 'Sparkling' });
  });

  it('should not ask anything when both sides typed the same thing', async () => {
    const { user } = await openEditor();
    store({ name: 'Summer' });
    change(nameField(), ' Summer ');
    await save(user);
    await waitFor(() => expect(api.reads).toBe(2));
    await waitFor(() => expect(screen.queryByRole('group', { name: TITLE })).toBeNull());

    await save(user);

    await screen.findByText('Recipe list');
    expect(statuses()).toEqual([409, 200]);
  });

  it('should ask again when the recipe changes once more before the choice', async () => {
    const { user, reread } = await openEditor();
    store({ name: 'Winter' });
    change(nameField(), 'Summer');
    await save(user);
    await user.click(within(await comparison()).getByRole('radio', { name: 'Keep mine' }));

    store({ name: 'Autumn' });
    await reread();

    const alert = await comparison();
    expect(await within(alert).findByText('Autumn')).toBeInTheDocument();
    expect(within(alert).queryByText('Winter')).not.toBeInTheDocument();
    expect(button(RESUME)).toBeDisabled();
  });

  it('should ask again when the recipe changes between the choice and the save', async () => {
    const { user } = await openEditor();
    store({ description: 'Sparkling' });
    change(nameField(), 'Summer');
    await save(user);
    await comparison();
    await user.click(button(RESUME));
    store({ notes: 'Tall glass' });

    await save(user);

    expect(within(await comparison()).getByText('Tall glass')).toBeInTheDocument();
    expect(statuses()).toEqual([409, 409]);
    expect(api.stored).toMatchObject({ name: 'Spritz', notes: 'Tall glass' });
  });

  it('should keep the draft and offer to read again when the saved recipe cannot be read', async () => {
    const { user } = await openEditor();
    store({ description: 'Sparkling' });
    change(nameField(), 'Summer');
    api.failReads = true;
    await save(user);
    const alert = await alertBox();
    const retry = await within(alert).findByRole('button', { name: 'Retry' }, { timeout: 15_000 });
    expect(nameField()).toHaveValue('Summer');
    expect(screen.queryByRole('button', { name: RESUME })).not.toBeInTheDocument();

    api.failReads = false;
    await user.click(retry);

    expect(await within(alert).findByText('Sparkling')).toBeInTheDocument();
    expect(statuses()).toEqual([409]);
  }, 20_000);

  it('should be readable in French and accessible', async () => {
    const { user } = await openEditor();
    await act(() => i18n.changeLanguage('fr'));
    store({ name: 'Hiver', notes: null });
    change(nameField(), 'Été');
    await user.click(button('Enregistrer'));

    const alert = await screen.findByRole('group', {
      name: 'Cette recette a été modifiée ailleurs',
    });
    expect(await within(alert).findByText('Vide')).toBeInTheDocument();
    expect(within(alert).getByRole('radio', { name: 'Garder la mienne' })).toBeInTheDocument();
    expect(await axe(alert)).toHaveNoViolations();
  });
});

describe('Enter on a button that settles the conflict', () => {
  it.each([RESUME, 'Drop my changes'])(
    'should send nothing while the key is held down: %s',
    async (name) => {
      const { user } = await openEditor();
      store({ description: 'Sparkling' });
      change(nameField(), 'Summer');
      await save(user);
      await comparison();
      act(() => button(name).focus());

      await user.keyboard('{Enter>4/}');

      expect(screen.queryByRole('group', { name: TITLE })).not.toBeInTheDocument();
      expect(button('Save')).toHaveFocus();
      expect(button('Save')).toBeEnabled();
      expect(statuses()).toEqual([409]);

      // Released, then pressed again: this one is meant for Save
      await user.keyboard('{Enter}');
      await screen.findByText('Recipe list');
      expect(statuses()).toEqual([409, 200]);
    },
  );

  it('should settle nothing with a key held down since another control', async () => {
    const { user } = await openEditor();
    store({ description: 'Sparkling' });
    change(nameField(), 'Summer');
    await save(user);
    await comparison();

    expect(fireEvent.keyDown(button(RESUME), { key: 'Enter', repeat: true })).toBe(false);
  });
});

describe('a read that mixes two versions', () => {
  /** The version already read, with the lines another tab saves meanwhile. */
  function mixNextRead() {
    const { stored } = api;
    const ingredients = [line([8], 5)];
    api.nextRead = () => ({ ...stored, ingredients });
    return () => store({ ingredients });
  }

  const quantity = () => screen.getByRole('spinbutton', { name: 'Qty' });

  it.each([
    { typed: 'the lines', edit: () => change(quantity(), '3'), kept: 3, isDisputed: true },
    { typed: 'the name', edit: () => change(nameField(), 'Summer'), kept: 2, isDisputed: false },
  ])('should still ask when $typed changed here', async ({ edit, kept, isDisputed }) => {
    const { user, reread } = await openEditor();
    edit();
    const storeLines = mixNextRead();
    await reread();
    expect(quantity()).toHaveValue(kept);
    storeLines();

    await save(user);

    const alert = await comparison();
    expect(alert).toHaveTextContent('5 cl Gin (preferred: Bottle 8)');
    expect(within(alert).queryAllByRole('radio')).toHaveLength(isDisputed ? 2 : 0);
    expect(quantity()).toHaveValue(kept);
    expect(statuses()).toEqual([409]);
    expect(api.stored.ingredients[0]?.quantity).toBe(5);
  });

  it('should show the lines at once while nothing is typed, and ask nothing about them', async () => {
    const { user, reread } = await openEditor();
    const storeLines = mixNextRead();
    await reread();
    await waitFor(() => expect(quantity()).toHaveValue(5));
    storeLines();
    change(nameField(), 'Summer');

    await save(user);
    await waitFor(() => expect(api.reads).toBe(3));
    await waitFor(() => expect(screen.queryByRole('group', { name: TITLE })).toBeNull());
    await save(user);

    await screen.findByText('Recipe list');
    expect(statuses()).toEqual([409, 200]);
    expect(api.stored).toMatchObject({ name: 'Summer', ingredients: [{ quantity: 5 }] });
  });
});

describe('a recipe back to a version this page had left', () => {
  /** Opens a first version, follows a second one, then types. */
  async function leaveFirstVersion() {
    const page = await openEditor();
    const first = api.stored;
    store({ description: 'Sparkling' });
    await page.reread();
    await waitFor(() => expect(field('Description')).toHaveValue('Sparkling'));
    change(nameField(), 'Summer');
    return { ...page, first };
  }

  it('should compare it after a refusal, and save from it', async () => {
    const { user, first } = await leaveFirstVersion();
    // A backup restored elsewhere
    api.stored = first;

    await save(user);

    expect(within(await comparison()).getByText('Bitter')).toBeInTheDocument();
    expect(nameField()).toHaveValue('Summer');
    await user.click(button(RESUME));
    await save(user);
    await screen.findByText('Recipe list');
    expect(statuses()).toEqual([409, 200]);
    expect(api.stored).toMatchObject({ name: 'Summer', description: 'Bitter' });
  });

  it('should not take it from an answer without a refusal', async () => {
    const { user, first, reread } = await leaveFirstVersion();
    api.nextRead = () => first;
    await reread();

    expect(screen.queryByRole('group', { name: TITLE })).not.toBeInTheDocument();
    expect(field('Description')).toHaveValue('Sparkling');
    await save(user);
    await screen.findByText('Recipe list');
    expect(statuses()).toEqual([200]);
  });

  it('should not take it from an answer older than the refusal', async () => {
    const { user, first, reread } = await leaveFirstVersion();
    const write = gate();
    const read = gate();
    api.beforeWrite = () => write.opened;
    await save(user);
    // Read during the save, before the change that refuses it
    api.nextRead = () => first;
    await reread();
    store({ description: 'Dry' });
    api.nextRead = () => read.opened.then(() => api.stored);

    await write.open();

    expect(await alertBox()).toHaveTextContent('Reading the recipe again');
    expect(screen.queryByText('Bitter')).not.toBeInTheDocument();
    await save(user);
    expect(statuses()).toEqual([409]);
    await read.open();
    expect(within(await comparison()).getByText('Dry')).toBeInTheDocument();
  });

  it('should read again rather than take the answer to the previous session', async () => {
    const { user, first } = await leaveFirstVersion();
    const read = gate();
    store({ description: 'Dry' });
    api.nextRead = () => read.opened.then(() => first);
    await save(user);
    await alertBox();
    const { reads } = api;

    act(() => storeSessionToken('replacement', undefined, true));
    await read.open();

    expect(within(await comparison()).getByText('Dry')).toBeInTheDocument();
    expect(screen.queryByText('Bitter')).not.toBeInTheDocument();
    expect(api.reads).toBe(reads + 1);
  });
});

describe('a save whose answer is lost', () => {
  it('should recognise its own recipe and go on without asking', async () => {
    const { user, reread } = await openEditor();
    change(nameField(), 'Summer');
    api.loseNext = true;
    await save(user);
    await waitFor(() => expect(button('Save')).toBeEnabled());
    change(field('Notes'), 'Small glass');

    await reread();

    expect(screen.queryByRole('group', { name: TITLE })).not.toBeInTheDocument();
    await save(user);
    await screen.findByText('Recipe list');
    expect(statuses()).toEqual([200, 200]);
    expect(api.stored).toMatchObject({ name: 'Summer', notes: 'Small glass' });
  });

  it('should ask when another tab changed the recipe since', async () => {
    const { user, reread } = await openEditor();
    change(nameField(), 'Summer');
    api.loseNext = true;
    await save(user);
    await waitFor(() => expect(button('Save')).toBeEnabled());
    store({ description: 'Sparkling' });

    await reread();

    expect(within(await comparison()).getByText('Sparkling')).toBeInTheDocument();
    expect(nameField()).toHaveValue('Summer');
  });
});

describe('a bottle deleted by this client (E-142)', () => {
  let release: () => void;

  function DeleteBottle() {
    const remove = useDeleteBottle();
    return (
      <>
        <button onClick={() => void remove(7, {})}>Delete 7</button>
        <Link to="/admin/cocktails/42">Open recipe</Link>
      </>
    );
  }

  /** Sends the DELETE of bottle 7, whose answer waits. */
  async function startDeletion() {
    const opened = await openEditor('bottles', <DeleteBottle />);
    const answered = new Promise<void>((resolve) => {
      release = resolve;
    });
    let received!: () => void;
    const sent = new Promise<void>((resolve) => {
      received = resolve;
    });
    let recipes: ReturnType<typeof store>[] = [];
    server.use(
      http.delete('/api/bottles/7', async () => {
        received();
        await answered;
        return HttpResponse.json({
          message: 'Deleted',
          deleted: true,
          impact: { cocktails: [], bottles: [], menus: [] },
          recipes,
        });
      }),
    );
    await opened.user.click(await screen.findByRole('button', { name: 'Delete 7' }));
    await sent;
    return {
      ...opened,
      async open() {
        await opened.user.click(link('Open recipe'));
        await screen.findByDisplayValue('Spritz');
      },
      /** The server deletes the bottle; its answer still has to reach the client. */
      remove() {
        deleted.add(7);
        const kept = api.stored.ingredients.map(({ quantity, preferredBottles }) =>
          line(
            preferredBottles.map(({ bottleId }) => bottleId).filter((id) => id !== 7),
            quantity,
          ),
        );
        recipes = [store({ ingredients: kept })];
      },
      answer: () => act(async () => release()),
    };
  }

  /** Opens the recipe while that DELETE is on its way. */
  async function openDuringDeletion() {
    const started = await startDeletion();
    await started.open();
    return started;
  }

  const NOTICE = 'The deleted bottle was removed from your draft’s preferences. You can save now.';

  it('should save the rest of the draft without another confirmation', async () => {
    const { user, remove, answer } = await openDuringDeletion();
    await user.click(box(9)!);
    remove();
    await answer();
    await screen.findByText(NOTICE);
    expect(screen.queryByRole('group', { name: TITLE })).not.toBeInTheDocument();

    await save(user);

    await screen.findByText('Recipe list');
    expect(statuses()).toEqual([200]);
    expect(api.writes[0]?.body.ingredients?.[0]?.preferredBottleIds).toEqual([8, 9]);
  });

  it('should withdraw the question once the answer tells who changed the recipe', async () => {
    const { user, remove, answer, reread } = await openDuringDeletion();
    change(nameField(), 'Summer');
    remove();
    await reread();
    await comparison();

    await answer();

    await waitFor(() => expect(screen.queryByRole('group', { name: TITLE })).toBeNull());
    expect(nameField()).toHaveValue('Summer');
    await save(user);
    await screen.findByText('Recipe list');
    expect(statuses()).toEqual([200]);
    expect(api.stored.name).toBe('Summer');
  });

  it('should still ask when another tab changed the recipe before the deletion', async () => {
    const { user, remove, answer } = await openDuringDeletion();
    await user.click(box(9)!);
    store({ description: 'Sparkling' });
    remove();
    await answer();
    await screen.findByText(NOTICE);

    const alert = await comparison();

    expect(await within(alert).findByText('Sparkling')).toBeInTheDocument();
    // Without bottle 7 on either side, the lines were only changed here
    expect(within(alert).queryByRole('radio')).not.toBeInTheDocument();
    await user.click(button(RESUME));
    await save(user);
    await screen.findByText('Recipe list');
    expect(api.writes.at(-1)?.body.ingredients?.[0]?.preferredBottleIds).toEqual([8, 9]);
    expect(api.stored.description).toBe('Sparkling');
  });

  describe('then undone by a backup restored elsewhere', () => {
    function restore(recipe: CocktailDetail) {
      deleted.clear();
      api.stored = recipe;
    }

    it('should compare the restored recipe after a refusal, and save from its version', async () => {
      const first = api.stored;
      const { user, remove, answer } = await openDuringDeletion();
      remove();
      await answer();
      await screen.findByText(NOTICE);
      change(nameField(), 'Summer');
      restore(first);

      await save(user);

      expect(await comparison()).toHaveTextContent('2 cl Gin (preferred: Bottle 7, Bottle 8)');
      await user.click(button(RESUME));
      await save(user);
      await screen.findByText('Recipe list');
      expect(statuses()).toEqual([409, 200]);
      expect(api.writes[1]?.body).toMatchObject({
        name: 'Summer',
        recipeVersion: first.recipeVersion,
        ingredients: [{ preferredBottleIds: [7, 8] }],
      });
    });

    it('should save from a recipe opened after the restoration', async () => {
      const first = api.stored;
      const { user, remove, answer, open } = await startDeletion();
      remove();
      await answer();
      restore(first);
      await open();
      change(nameField(), 'Summer');

      await save(user);
      // The first save still follows the deletion: its refusal tells that it was undone
      await waitFor(() => expect(api.reads).toBe(2));
      await waitFor(() => expect(screen.queryByRole('group', { name: TITLE })).toBeNull());
      await save(user);

      await screen.findByText('Recipe list');
      expect(statuses()).toEqual([409, 200]);
      expect(api.stored).toMatchObject({ name: 'Summer' });
      expect(api.writes[1]?.body.recipeVersion).toBe(first.recipeVersion);
    });
  });

  it('should send the version of the deletion with a save that waited for the network', async () => {
    const { user, remove, answer } = await openDuringDeletion();
    await user.click(box(9)!);
    act(() => onlineManager.setOnline(false));
    await save(user);
    remove();
    await answer();
    await screen.findByText(NOTICE);
    expect(statuses()).toEqual([]);

    act(() => onlineManager.setOnline(true));

    await screen.findByText('Recipe list');
    expect(statuses()).toEqual([200]);
    expect(api.writes[0]?.body.ingredients?.[0]?.preferredBottleIds).toEqual([8, 9]);
  });
});

it('should name a bottle deleted elsewhere on its line once the draft is resumed (E-153)', async () => {
  const { user } = await openEditor();
  await user.click(box(9)!);
  deleted.add(7);
  store({ ingredients: [line([8])] });
  await save(user);
  await user.click(within(await comparison()).getByRole('radio', { name: 'Keep mine' }));
  await user.click(button(RESUME));

  await save(user);

  await waitFor(() => expect(statuses()).toEqual([409, 400]));
  expect(api.writes[1]?.body.ingredients?.[0]?.preferredBottleIds).toEqual([7, 8, 9]);
  expect(nameField()).toHaveValue('Spritz');
});

it('should save a new recipe again with the version its creation answered', async () => {
  const { user } = await openEditor('cocktails/new');
  await screen.findByRole('heading', { name: 'Add Cocktail' });
  server.use(
    http.post('/api/cocktails', () => HttpResponse.json(api.stored, { status: 201 })),
    http.post(`${URL}/image`, () => HttpResponse.json({ error: 'Busy' }, { status: 503 })),
  );
  change(nameField(), 'Spritz');
  await user.upload(getFileInput(), new File(['photo'], 'photo.png', { type: 'image/png' }));
  await save(user);
  await screen.findByRole('heading', { name: 'Edit Cocktail' });
  change(nameField(), 'Summer');

  await save(user);

  await waitFor(() => expect(statuses()).toEqual([200]));
});
