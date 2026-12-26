import { beforeEach, describe, expect, it } from 'vitest';
import { http } from 'msw';
import i18n from '../../../i18n';
import { axe } from '../../../test/axe';
import {
  api,
  applyAgain,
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
import { errorResponse } from '../../../test/msw/utils';
import { act, screen, waitFor, within } from '../../../test/test-utils';

setupConflictTests();

describe('a click on a menu that changed elsewhere', () => {
  it('shows the current state and what was not saved, and sends nothing by itself', async () => {
    const { user, container } = await openEditor();
    elsewhere.add(3);

    await user.click(hide('Mojito'));

    expect(await upToDate()).toHaveTextContent('This change was not saved: Hide Mojito.');
    // The title interrupts the reader; the refusal is not also a toast
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([TITLE, '']);
    // The cocktail added elsewhere, and the refused click undone
    expect(hide('Spritz')).toBeInTheDocument();
    expect(hide('Mojito')).toBeInTheDocument();
    expect(statuses()).toEqual([409]);
    expect(api.reads).toBe(2);
    expect(await axe(container)).toHaveNoViolations();
    // A gesture more, or the state now shown, is read out as well
    expect(screen.getByText(/^This change was not saved/).parentElement).toHaveAttribute(
      'aria-live',
      'polite',
    );
  });

  it('makes the same click again on the current state, when asked', async () => {
    const { user } = await openEditor();
    elsewhere.add(3);
    await user.click(hide('Mojito'));

    await user.click(await applyAgain());

    await waitFor(() => expect(statuses()).toEqual([409, 200]));
    await noConflict();
    expect(api.writes[1]!.body.compositionVersion).toBe('v2');
    expect(storedCocktails()).toEqual([
      [1, true],
      [2, false],
      [3, false],
    ]);
    // The button that had the focus is gone
    expect(screen.getByRole('heading', { name: 'Edit Menu' }).parentElement).toHaveFocus();
  });

  it('keeps the current state when the admin prefers it', async () => {
    const { user } = await openEditor();
    elsewhere.add(3);
    await user.click(screen.getByRole('button', { name: 'Remove Mojito from the menu' }));
    await upToDate();

    await user.click(screen.getByRole('button', { name: 'Keep the current state' }));

    await noConflict();
    expect(statuses()).toEqual([409]);
    expect(storedCocktails()).toHaveLength(3);
    // The page starts again from the state it shows
    await user.click(hide('Negroni'));
    await waitFor(() => expect(statuses()).toEqual([409, 200]));
  });

  it('says so when the change is no longer possible, and does not offer to make it again', async () => {
    const { user } = await openEditor();
    elsewhere.remove(1);

    await user.click(hide('Mojito'));

    expect(await upToDate()).toHaveTextContent('No longer possible: Hide Mojito.');
    expect(screen.queryByRole('button', { name: /^Make/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep the current state' })).toBeInTheDocument();
  });

  it('keeps the draft, and waits for the current state, when it cannot be read', async () => {
    const { user } = await openEditor();
    const description = screen.getByRole('textbox', { name: 'Description' });
    await user.type(description, ' and more');
    elsewhere.add(3);
    api.failRead = () => errorResponse(429, 'Busy');

    await user.click(hide('Mojito'));

    await screen.findByText('This menu could not be refreshed. Your edits are still here.');
    expect(await conflict()).toHaveTextContent('The page does not show its current state yet.');
    expect(await applyAgain()).toBeDisabled();
    api.failRead = undefined;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await upToDate();
    expect(description).toHaveValue('Long drinks and more');
    await user.click(await applyAgain());
    await waitFor(() => expect(statuses()).toEqual([409, 200]));
  });

  it('is told in French', async () => {
    await i18n.changeLanguage('en');
    const { user } = await openEditor();
    elsewhere.add(3);
    await user.click(moveUp('Negroni'));
    await upToDate();
    await act(() => i18n.changeLanguage('fr'));

    const alert = await screen.findByRole('group', { name: 'Cette carte a été modifiée ailleurs' });
    expect(alert).toHaveTextContent(
      'Cette modification n’a pas été enregistrée : Placer Negroni avant Mojito.',
    );
    expect(
      within(alert).getByRole('button', { name: 'Refaire cette modification' }),
    ).toBeInTheDocument();
  });
});

describe('quick clicks', () => {
  async function clickThreeTimes(user: Awaited<ReturnType<typeof openEditor>>['user']) {
    const release = hold();
    await user.click(hide('Mojito'));
    await user.click(moveUp('Negroni'));
    await user.click(screen.getByRole('button', { name: 'Add Cocktail' }));
    await user.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: /^Daiquiri/ }),
    );
    release();
  }
  const ACTIONS = 'Hide Mojito, Move Negroni above Mojito, Add Daiquiri.';

  it('are each saved on top of the last one, without reading the menu in between', async () => {
    const { user } = await openEditor();

    await clickThreeTimes(user);

    await waitFor(() => expect(statuses()).toEqual([200, 200, 200]));
    expect(api.writes.map(({ body }) => body.compositionVersion)).toEqual(['v1', 'v2', 'v3']);
    await waitFor(() => expect(api.reads).toBe(2));
    expect(storedCocktails()).toEqual([
      [2, false],
      [1, true],
      [4, false],
    ]);
  });

  it('are all kept, in order, through a second conflict', async () => {
    const { user } = await openEditor();
    elsewhere.add(3);

    await clickThreeTimes(user);

    expect(await upToDate()).toHaveTextContent(`These 3 changes were not saved: ${ACTIONS}`);
    expect(statuses()).toEqual([409, 409, 409]);

    // The menu changes once more before the admin answers
    elsewhere.remove(3);
    await user.click(await applyAgain());
    // The first refusal stops the others
    await waitFor(() => expect(api.writes).toHaveLength(4));
    expect(await upToDate()).toHaveTextContent(`These 3 changes were not saved: ${ACTIONS}`);

    await user.click(await applyAgain());
    await waitFor(() => expect(statuses().slice(4)).toEqual([200, 200, 200]));
    await noConflict();
    expect(storedCocktails()).toEqual([
      [2, false],
      [1, true],
      [4, false],
    ]);
  });

  it('keep only what is still to save when the second conflict comes halfway', async () => {
    const { user } = await openEditor();
    elsewhere.add(3);
    await clickThreeTimes(user);
    await upToDate();
    api.before.set(5, () => elsewhere.remove(3));

    await user.click(await applyAgain());

    await waitFor(() => expect(statuses().slice(3)).toEqual([200, 409]));
    expect(await upToDate()).toHaveTextContent(
      'These 2 changes were not saved: Move Negroni above Mojito, Add Daiquiri.',
    );
    expect(screen.getByRole('button', { name: 'Hidden, Show Mojito' })).toBeInTheDocument();
  });
});

describe('the other lists of a menu', () => {
  beforeEach(() => storeBottleMenu());

  it('makes a move of a bottle again among the bottles added since', async () => {
    const { user } = await openEditor();
    elsewhere.add(3);

    await user.click(moveUp('Negroni'));
    await user.click(await applyAgain());

    await waitFor(() => expect(statuses()).toEqual([409, 200]));
    expect(api.writes[1]!.body).toEqual({ ids: [2, 1, 3], compositionVersion: 'v2' });
  });

  it('makes a move of a section again', async () => {
    const { user } = await openEditor();
    elsewhere.add(3);

    await user.click(moveUp('Signatures'));
    expect(await upToDate()).toHaveTextContent('Move Signatures above Classics');
    await user.click(await applyAgain());

    await waitFor(() => expect(statuses()).toEqual([409, 200]));
    expect(api.writes[1]!.body).toEqual({ sectionIds: [8, 7], compositionVersion: 'v2' });
  });

  it('saves a change of one bottle, then refuses a move made from the same outdated page', async () => {
    const { user } = await openEditor();
    elsewhere.add(3);
    const release = hold();

    await user.click(hide('Mojito'));
    await user.click(moveUp('Negroni'));
    release();

    expect(await upToDate()).toHaveTextContent(
      'This change was not saved: Move Negroni above Mojito.',
    );
    expect(api.stored.bottles.map(({ isHidden }) => isHidden)).toEqual([true, false, false]);
    expect(statuses()).toEqual([409]);
  });

  it('follows the version through its own changes: a quick move after one is accepted', async () => {
    const { user } = await openEditor();
    const release = hold();

    await user.click(hide('Mojito'));
    await user.click(moveUp('Negroni'));
    release();

    await waitFor(() => expect(statuses()).toEqual([200]));
    expect(api.writes[0]!.body).toEqual({ ids: [2, 1], compositionVersion: 'v2' });
  });

  it('follows its own synchronization, not a change made elsewhere before it', async () => {
    api.stored = { ...api.stored, slug: 'aperitifs' };
    const { user, settled } = await openEditor();
    const syncThenMove = async (name: string) => {
      const release = hold();
      await user.click(screen.getByRole('button', { name: 'Synchronize' }));
      await user.click(moveUp(name));
      release();
    };

    await syncThenMove('Negroni');
    await waitFor(() => expect(statuses()).toEqual([200]));

    await settled();
    elsewhere.add(4);
    await syncThenMove('Mojito');
    await waitFor(() => expect(statuses()).toEqual([200, 409]));
    await upToDate();
  });
});

it('tells a refusal that comes after the page was left, and shows it on the way back', async () => {
  const { user } = await openEditor();
  elsewhere.add(3);
  const release = hold();
  await user.click(hide('Mojito'));
  await user.click(screen.getByRole('link', { name: 'Leave' }));
  await screen.findByText('All menus');

  release();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    `This change to the menu “${api.stored.name}” was not saved: Hide Mojito. Open the menu to make it again.`,
  );
  await user.click(screen.getByRole('link', { name: 'Come back' }));

  expect(await upToDate()).toHaveTextContent('Hide Mojito');
});

it('shows any other refusal as before, as a toast', async () => {
  server.use(http.put('/api/menus/3', () => errorResponse(409, 'Another refusal')));
  const { user } = await openEditor();

  await user.click(hide('Mojito'));

  expect(await screen.findByRole('alert')).toHaveTextContent('Another refusal');
  expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
});
