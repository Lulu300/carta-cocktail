import { describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { buildMenu, buildMenuCocktail } from '../../../test/factories';
import {
  api,
  applyAgain,
  bottleEntry,
  cocktailEntry,
  conflict,
  elsewhere,
  hide,
  hold,
  moveUp,
  noConflict,
  openEditor,
  setupConflictTests,
  statuses,
  storeBottleMenu,
  storedCocktails,
  TITLE,
  upToDate,
} from '../../../test/menuConflict';
import { server } from '../../../test/msw/server';
import { errorResponse, mockApiResponse, readJsonObject } from '../../../test/msw/utils';
import { screen, waitFor, within } from '../../../test/test-utils';
import type { MenuDetail } from '../../../types';

/** What the admin agrees to when making a change again, and what is kept until it is saved. */

setupConflictTests();

const OUTDATED = 'The page does not show its current state yet.';
type User = Awaited<ReturnType<typeof openEditor>>['user'];

/** Two quick clicks on a menu that changed elsewhere: both are refused. */
async function refuseTwo(user: User) {
  elsewhere.add(3);
  const release = hold();
  await user.click(hide('Mojito'));
  await user.click(moveUp('Negroni'));
  release();
  await upToDate();
}

describe('a bottle added or put back before the answer to a conflict', () => {
  const cases = [
    ['added', 'summer', 'Add Daiquiri to the menu'],
    ['put back', 'aperitifs', 'Put Daiquiri back in the menu'],
  ] as const;

  async function conflictThenBottle(slug: string, button: string) {
    storeBottleMenu(slug);
    const { menuId, bottleId, bottle } = bottleEntry(4);
    mockApiResponse('get', '/api/menu-bottles/menu/3/exclusions', [
      { menuId, bottleId, bottle, createdAt: '2026-12-01T00:00:00.000Z' },
    ]);
    const { user } = await openEditor();
    elsewhere.add(3);
    await user.click(moveUp('Negroni'));
    await upToDate();
    const release = hold();
    await user.click(await screen.findByRole('button', { name: button }));
    return { user, release };
  }

  it.each(cases)('waits for its id: a bottle %s', async (_label, slug, button) => {
    const { user, release } = await conflictThenBottle(slug, button);

    expect(await conflict()).toHaveTextContent(OUTDATED);
    expect(await applyAgain()).toBeDisabled();
    release();
    await upToDate();
    await user.click(await applyAgain());

    await waitFor(() => expect(statuses()).toEqual([409, 200]));
    expect(api.writes[1]!.body).toEqual({ ids: [2, 1, 3, 4], compositionVersion: 'v3' });
    await noConflict();
  });

  it.each(cases)('waits for a read that failed: a bottle %s', async (_label, slug, button) => {
    const { user, release } = await conflictThenBottle(slug, button);
    api.failRead = () => errorResponse(500, 'Down');
    release();

    await screen.findByText('This menu could not be refreshed. Your edits are still here.');
    expect(await conflict()).toHaveTextContent('Move Negroni above Mojito');
    expect(await applyAgain()).toBeDisabled();
    api.failRead = undefined;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await upToDate();
    await user.click(await applyAgain());

    await waitFor(() => expect(statuses()).toEqual([409, 200]));
    expect(api.writes[1]!.body.ids).toEqual([2, 1, 3, 4]);
  });
});

describe('a change made again that is not saved', () => {
  it.each([400, 429])('stays in the alert with the next ones after a %s', async (status) => {
    const { user } = await openEditor();
    await refuseTwo(user);
    api.failures.set(3, { isSaved: false, answer: () => errorResponse(status, 'Not now') });

    await user.click(await applyAgain());

    expect(await screen.findByText('Not now')).toBeInTheDocument();
    expect(await upToDate()).toHaveTextContent(
      'These 2 changes were not saved: Hide Mojito, Move Negroni above Mojito.',
    );
    // Neither the next change nor a second try is sent by itself
    expect(statuses()).toEqual([409, 409, status]);
    await user.click(await applyAgain());
    await waitFor(() => expect(statuses().slice(3)).toEqual([200, 200]));
    await noConflict();
    expect(storedCocktails()).toEqual([
      [2, false],
      [1, true],
      [3, false],
    ]);
  });

  it('is offered again when the server failed before saving it', async () => {
    const { user } = await openEditor();
    await refuseTwo(user);
    api.failures.set(3, { isSaved: false, answer: () => errorResponse(500, 'Broken') });

    await user.click(await applyAgain());

    const alert = await upToDate();
    expect(alert).toHaveTextContent('This change was not saved: Move Negroni above Mojito.');
    expect(alert).toHaveTextContent('The server did not confirm: Hide Mojito.');
    expect(within(alert).getByRole('button', { name: 'Make these changes again' })).toBeEnabled();
  });

  it.each([
    ['a 504', () => errorResponse(504, 'Too late')],
    ['a lost connection', () => HttpResponse.error()],
  ])('is not made twice when %s hid that it was saved', async (_label, answer) => {
    const { user } = await openEditor();
    await refuseTwo(user);
    api.failures.set(3, { isSaved: true, answer });

    await user.click(await applyAgain());

    expect(await upToDate()).toHaveTextContent('Already done: Hide Mojito.');
    expect(screen.getByRole('button', { name: 'Hidden, Show Mojito' })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Make this change again' }));
    await noConflict();
    expect(api.writes).toHaveLength(4);
    expect(storedCocktails()).toEqual([
      [2, false],
      [1, true],
      [3, false],
    ]);
  });

  it('is sent once for a double click', async () => {
    const { user, settled } = await openEditor();
    elsewhere.add(3);
    await user.click(hide('Mojito'));
    await upToDate();

    await user.dblClick(await applyAgain());

    await noConflict();
    await settled();
    expect(statuses()).toEqual([409, 200]);
  });
});

describe('what the alert offers', () => {
  const sectionOf = (name: string) => screen.getByLabelText(`Section of ${name}`);

  it('names a section as it is called now', async () => {
    const { user } = await openEditor();
    elsewhere.renameSection(8, 'Archives');

    await user.selectOptions(sectionOf('Mojito'), 'Signatures');

    expect(await upToDate()).toHaveTextContent('Move Mojito to “Archives”');
    await user.click(await applyAgain());
    await waitFor(() => expect(statuses()).toEqual([409, 200]));
    expect(api.stored.cocktails[0]).toMatchObject({ cocktailId: 1, menuSectionId: 8 });
  });

  it('does not offer a section deleted since', async () => {
    const { user } = await openEditor();
    elsewhere.removeSection(8);

    await user.selectOptions(sectionOf('Mojito'), 'Signatures');

    expect(await upToDate()).toHaveTextContent('No longer possible: Move Mojito to “Signatures”.');
    expect(screen.queryByRole('button', { name: /^Make/ })).not.toBeInTheDocument();
  });

  it('names the neighbour of a move, which can now be several rows away', async () => {
    const { user } = await openEditor();
    api.before.set(1, () => {
      elsewhere.remove(2);
      elsewhere.add(3);
      elsewhere.add(2);
    });

    await user.click(moveUp('Negroni'));

    expect(await upToDate()).toHaveTextContent('Move Negroni above Mojito');
    await user.click(await applyAgain());
    await waitFor(() => expect(storedCocktails().map(([id]) => id)).toEqual([2, 1, 3]));
  });

  it('forgets a change the admin has decided on again since', async () => {
    const { user, settled } = await openEditor();
    await refuseTwo(user);

    await user.click(hide('Mojito'));
    await user.click(await screen.findByRole('button', { name: 'Hidden, Show Mojito' }));
    await settled();

    const alert = await upToDate();
    expect(alert).toHaveTextContent('This change was not saved: Move Negroni above Mojito.');
    expect(alert).not.toHaveTextContent('Hide Mojito');
  });
});

it('names the menu of a refusal that comes while another menu is open', async () => {
  const other = buildMenu({
    id: 4,
    name: 'Winter',
    cocktails: [buildMenuCocktail({ id: 9, menuId: 4, cocktail: { name: 'Hot toddy' } })],
  });
  mockApiResponse('get', '/api/menus/4', other);
  const { user } = await openEditor();
  elsewhere.add(3);
  const release = hold();
  await user.click(hide('Mojito'));
  await user.click(screen.getByRole('link', { name: 'Other menu' }));
  await screen.findByRole('button', { name: 'Remove Hot toddy from the menu' });

  release();

  await screen.findByText(new RegExp(`the menu “${api.stored.name}” was not saved: Hide Mojito`));
  expect(screen.queryByRole('group', { name: TITLE })).not.toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Come back' }));
  expect(await upToDate()).toHaveTextContent('Hide Mojito');
});

it('keeps saving with a backend older than the page, which knows no version', async () => {
  const older: Partial<MenuDetail> = { ...api.stored };
  delete older.compositionVersion;
  const bodies: Record<string, unknown>[] = [];
  let cocktails = [cocktailEntry(1), cocktailEntry(2)];
  server.use(
    http.get('/api/menus/3', () => HttpResponse.json({ ...older, cocktails })),
    http.put('/api/menus/3', async ({ request }) => {
      const body = await readJsonObject(request);
      bodies.push(body);
      cocktails = (body.cocktails as { cocktailId: number; isHidden: boolean }[]).map((item) =>
        cocktailEntry(item.cocktailId, item.isHidden),
      );
      return HttpResponse.json({ ...older, cocktails });
    }),
  );
  const { user, settled } = await openEditor();

  await user.click(hide('Mojito'));
  await user.click(moveUp('Negroni'));

  await waitFor(() => expect(bodies).toHaveLength(2));
  await settled();
  expect(cocktails.map((item) => [item.cocktailId, item.isHidden])).toEqual([
    [2, false],
    [1, true],
  ]);
  expect(screen.queryByRole('alert')?.textContent ?? '').toBe('');
});
