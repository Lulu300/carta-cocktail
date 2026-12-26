import { describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { buildMenu } from '../../../test/factories';
import {
  api,
  applyAgain,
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
  storedCocktails,
  upToDate,
} from '../../../test/menuConflict';
import { server } from '../../../test/msw/server';
import { errorResponse, mockApiResponse } from '../../../test/msw/utils';
import { screen, waitFor, within } from '../../../test/test-utils';

/** What the admin decides while kept changes are made again, or once they cannot be (task C-76). */

setupConflictTests();

type User = Awaited<ReturnType<typeof openEditor>>['user'];

const show = (name: string) => screen.findByRole('button', { name: `Hidden, Show ${name}` });
const failWith = (status: number) => ({
  isSaved: false,
  answer: () => errorResponse(status, `Error ${status}`),
});

describe('a newer choice made while older changes are made again', () => {
  /**
   * Three refused clicks are made again. While the first request waits, the admin shows Mojito,
   * which the second one is about to hide. The writes 1 to 3 are the refusals, 4 is the first
   * change made again and 5 the newer choice, unless the first one succeeds.
   */
  async function showDuringReplay(user: User) {
    elsewhere.add(3);
    const releaseClicks = hold();
    await user.click(moveUp('Negroni'));
    await user.click(hide('Mojito'));
    await user.click(hide('Negroni'));
    releaseClicks();
    await upToDate();
    const release = hold();
    await user.click(await applyAgain());
    await user.click(await show('Mojito'));
    return release;
  }

  it.each([
    [429, 'These 2 changes were not saved: Move Negroni above Mojito, Hide Negroni.'],
    [500, 'The server did not confirm: Move Negroni above Mojito.'],
  ])('takes the place of the older one once saved, after a %s', async (status, message) => {
    const { user, settled } = await openEditor();
    api.failures.set(4, failWith(status));
    const release = await showDuringReplay(user);
    // The answers cannot come in the other order: the newer choice has not left yet
    expect(api.received).toBe(4);

    release();

    await waitFor(() => expect(statuses().slice(3)).toEqual([status, 200]));
    await settled();
    const alert = await upToDate();
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent('Hide Negroni');
    expect(alert).not.toHaveTextContent('Hide Mojito');
    // The others are made again only when asked, and the newer choice stands
    expect(api.writes).toHaveLength(5);
    await user.click(await applyAgain());
    await noConflict();
    await settled();
    expect(storedCocktails()).toEqual([
      [2, true],
      [1, false],
      [3, false],
    ]);
  });

  it.each([400, 500])('leaves the older one in the alert when it ends in a %s', async (status) => {
    const { user, settled } = await openEditor();
    api.failures.set(4, failWith(429)).set(5, failWith(status));
    const release = await showDuringReplay(user);

    release();

    expect(await screen.findByText(`Error ${status}`)).toBeInTheDocument();
    await settled();
    expect(await upToDate()).toHaveTextContent(
      'These 3 changes were not saved: Move Negroni above Mojito, Hide Mojito, Hide Negroni.',
    );
    expect(statuses().slice(3)).toEqual([429, status]);
  });

  it('is kept instead of the older one when the menu changed once more', async () => {
    const { user, settled } = await openEditor();
    api.failures.set(4, failWith(429));
    api.before.set(5, () => elsewhere.add(4));
    const release = await showDuringReplay(user);

    release();

    await waitFor(() => expect(statuses().slice(3)).toEqual([429, 409]));
    await settled();
    const alert = await upToDate();
    expect(alert).toHaveTextContent('Already done: Show Mojito.');
    expect(alert).not.toHaveTextContent('Hide Mojito');
  });

  it('does not take the place of an even newer one', async () => {
    const { user, settled } = await openEditor();
    api.failures.set(4, failWith(429));
    api.before.set(6, () => elsewhere.add(4));
    const release = await showDuringReplay(user);
    await user.click(hide('Mojito'));

    release();

    await waitFor(() => expect(statuses().slice(3)).toEqual([429, 200, 409]));
    await settled();
    // Last in the list: it is the newer click, not the one made again
    expect(await upToDate()).toHaveTextContent(
      'These 3 changes were not saved: Move Negroni above Mojito, Hide Negroni, Hide Mojito.',
    );
  });

  it('waits for the admin when the older one was saved without an answer', async () => {
    const { user, settled } = await openEditor();
    elsewhere.add(3);
    await user.click(hide('Mojito'));
    await upToDate();
    api.failures.set(2, { isSaved: true, answer: () => HttpResponse.error() });
    const release = hold();
    await user.click(await applyAgain());
    await user.click(await show('Mojito'));

    release();

    await waitFor(() => expect(api.writes).toHaveLength(3));
    await settled();
    const alert = await upToDate();
    expect(alert).toHaveTextContent('This change was not saved: Show Mojito.');
    expect(alert).not.toHaveTextContent('Hide Mojito');
    expect(storedCocktails()[0]).toEqual([1, true]);
    await user.click(await applyAgain());
    await noConflict();
    expect(storedCocktails()[0]).toEqual([1, false]);
  });

  it('leaves the changes kept for another menu, even on the same cocktail', async () => {
    const other = buildMenu({ id: 4, name: 'Winter', cocktails: [cocktailEntry(1)] });
    mockApiResponse('get', '/api/menus/4', other);
    let otherWrites = 0;
    server.use(
      http.put('/api/menus/4', () => {
        otherWrites += 1;
        return HttpResponse.json(other);
      }),
    );
    const { user, settled } = await openEditor();
    elsewhere.add(3);
    await user.click(hide('Mojito'));
    await upToDate();

    await user.click(screen.getByRole('link', { name: 'Other menu' }));
    await screen.findByDisplayValue('Winter');
    await user.click(hide('Mojito'));
    await waitFor(() => expect(otherWrites).toBe(1));
    await settled();
    await user.click(screen.getByRole('link', { name: 'Come back' }));

    expect(await upToDate()).toHaveTextContent('This change was not saved: Hide Mojito.');
  });
});

describe('a change that can never be saved: a cocktail deleted elsewhere', () => {
  const ALL =
    'These 3 changes were not saved: Add Daiquiri, Move Negroni above Mojito, Hide Mojito.';

  /** Daiquiri heads the three refused clicks, and is deleted before they are made again. */
  async function replayInVain(user: User, settled: () => Promise<void>) {
    elsewhere.add(3);
    const release = hold();
    await user.click(screen.getByRole('button', { name: 'Add Cocktail' }));
    await user.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: /^Daiquiri/ }),
    );
    await user.click(moveUp('Negroni'));
    await user.click(hide('Mojito'));
    release();
    expect(await upToDate()).toHaveTextContent(ALL);
    api.deletedCocktails.add(4);
    await user.click(await applyAgain());
    await waitFor(() => expect(statuses()).toEqual([409, 409, 409, 400]));
    await settled();
  }

  it('stops the next ones each time it is tried, and sends nothing by itself', async () => {
    const { user, settled } = await openEditor();
    await replayInVain(user, settled);

    expect(await screen.findByText('Invalid reference')).toBeInTheDocument();
    expect(await upToDate()).toHaveTextContent(ALL);
    await user.click(await applyAgain());

    await waitFor(() => expect(statuses().slice(3)).toEqual([400, 400]));
    await settled();
    expect(await upToDate()).toHaveTextContent(ALL);
    expect(api.received).toBe(5);
    expect(storedCocktails()).toEqual([
      [1, false],
      [2, false],
      [3, false],
    ]);
  });

  it('is left behind by keeping the current state, then making the others by hand', async () => {
    const { user, settled } = await openEditor();
    await replayInVain(user, settled);

    await user.click(
      within(await conflict()).getByRole('button', { name: 'Keep the current state' }),
    );
    await noConflict();
    await settled();
    // The answer itself sends nothing
    expect(api.received).toBe(4);
    await user.click(moveUp('Negroni'));
    await user.click(hide('Mojito'));

    await waitFor(() => expect(statuses().slice(4)).toEqual([200, 200]));
    await settled();
    await noConflict();
    expect(storedCocktails()).toEqual([
      [2, false],
      [1, true],
      [3, false],
    ]);
  });
});
