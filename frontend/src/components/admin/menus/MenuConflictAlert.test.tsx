import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Link, Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import i18n from '../../../i18n';
import MenuBottleEditPage from '../../../pages/admin/MenuBottleEditPage';
import MenuEditPage from '../../../pages/admin/MenuEditPage';
import { axe } from '../../../test/axe';
import {
  buildCocktail,
  buildMenu,
  buildMenuBottle,
  buildMenuCocktail,
  buildMenuSection,
} from '../../../test/factories';
import { clearToasts, renderWithFeedback } from '../../../test/feedback';
import { server } from '../../../test/msw/server';
import { errorResponse, mockApiResponse, readJsonObject } from '../../../test/msw/utils';
import { createTestQueryClient, screen, waitFor, within } from '../../../test/test-utils';
import type { MenuDetail } from '../../../types';
import { menuEditorPath } from './bottleMenuType';

/**
 * The editor of a menu that another tab changes (task C-76). The server below keeps the version
 * of the composition as the real one does: a list made from an outdated version is refused.
 */

const NAMES: Record<number, string> = { 1: 'Mojito', 2: 'Negroni', 3: 'Spritz', 4: 'Daiquiri' };
const cocktailEntry = (id: number, isHidden = false) =>
  buildMenuCocktail({ id, menuId: 3, isHidden, cocktail: { name: NAMES[id] } });
const bottleEntry = (id: number, isHidden = false) =>
  buildMenuBottle({ id, menuId: 3, isHidden, bottle: { name: NAMES[id] } });
const sections = [
  buildMenuSection({ id: 7, menuId: 3, name: 'Classics', position: 0 }),
  buildMenuSection({ id: 8, menuId: 3, name: 'Signatures', position: 1 }),
];

let stored: MenuDetail;
let version: number;
let reads: number;
/** The requests that replace or sort a list, in order, with the status answered. */
let writes: { status: number; body: Record<string, unknown> }[];
/** Runs once, before the server handles the write of this rank (from 1). */
let before: Map<number, () => void>;
let failRead: (() => Response) | undefined;
/** Holds every write until the test releases it: the clicks made meanwhile wait in the queue. */
let held: Promise<void> | undefined;
function hold(): () => void {
  let release!: () => void;
  held = new Promise((resolve) => {
    release = resolve;
  });
  return release;
}

function store(changes: Partial<MenuDetail>) {
  version += 1;
  stored = { ...stored, ...changes, compositionVersion: `v${version}` };
}

/** Another tab, or a script, that changes the menu. */
const elsewhere = {
  add: (id: number) =>
    store(
      stored.type === 'COCKTAILS'
        ? { cocktails: [...stored.cocktails, cocktailEntry(id)] }
        : { bottles: [...stored.bottles, bottleEntry(id)] },
    ),
  remove: (id: number) =>
    store({ cocktails: stored.cocktails.filter(({ cocktailId }) => cocktailId !== id) }),
};

/** Stores a complete list, unless the version it was made from is outdated. */
async function answerList(
  request: Request,
  apply: (body: Record<string, unknown>) => Partial<MenuDetail>,
) {
  const body = await readJsonObject(request);
  await held;
  before.get(writes.length + 1)?.();
  const previousVersion = stored.compositionVersion;
  const isStale = body.compositionVersion !== previousVersion;
  writes.push({ status: isStale ? 409 : 200, body });
  if (isStale) {
    return HttpResponse.json(
      { error: 'Read it again', details: { reason: 'compositionVersionStale' } },
      { status: 409 },
    );
  }
  store(apply(body));
  return HttpResponse.json({
    ...stored,
    composition: { previousVersion, version: stored.compositionVersion },
  });
}

function sorted<T extends { id: number }>(rows: T[], ids: unknown): T[] {
  return (ids as number[]).map((id) => rows.find((row) => row.id === id)!);
}

beforeEach(() => {
  version = 1;
  reads = 0;
  writes = [];
  before = new Map();
  failRead = undefined;
  held = undefined;
  stored = buildMenu({
    id: 3,
    slug: 'summer',
    description: 'Long drinks',
    compositionVersion: 'v1',
    sections,
    cocktails: [cocktailEntry(1), cocktailEntry(2)],
  });
  mockApiResponse(
    'get',
    '/api/cocktails',
    [1, 2, 3, 4].map((id) => buildCocktail({ id, name: NAMES[id] })),
  );
  server.use(
    http.get('/api/menus/3', () => {
      reads += 1;
      return failRead?.() ?? HttpResponse.json(stored);
    }),
    http.put('/api/menus/3', ({ request }) =>
      answerList(request, ({ cocktails }) => ({
        cocktails: (cocktails as { cocktailId: number; isHidden: boolean }[]).map((item) =>
          cocktailEntry(item.cocktailId, item.isHidden),
        ),
      })),
    ),
    http.post('/api/menu-sections/menu/3/sections/reorder', ({ request }) =>
      answerList(request, ({ sectionIds }) => ({ sections: sorted(stored.sections, sectionIds) })),
    ),
    http.post('/api/menu-bottles/menu/3/reorder', ({ request }) =>
      answerList(request, ({ ids }) => ({ bottles: sorted(stored.bottles, ids) })),
    ),
    http.put('/api/menu-bottles/menu/3/entries', async ({ request }) => {
      const { ids, isHidden } = await readJsonObject(request);
      await held;
      const previousVersion = stored.compositionVersion;
      store({
        bottles: stored.bottles.map((entry) =>
          (ids as number[]).includes(entry.id) ? { ...entry, isHidden: isHidden === true } : entry,
        ),
      });
      return HttpResponse.json({
        message: 'OK',
        composition: { previousVersion, version: stored.compositionVersion },
      });
    }),
    http.post('/api/menu-bottles/menu/3/sync', async () => {
      await held;
      const previousVersion = stored.compositionVersion;
      elsewhere.add(3);
      return HttpResponse.json({
        message: 'OK',
        added: 1,
        removed: 0,
        composition: { previousVersion, version: stored.compositionVersion },
      });
    }),
  );
});

afterEach(clearToasts);

async function openEditor() {
  const user = userEvent.setup();
  const queryClient = createTestQueryClient();
  window.history.pushState({}, '', menuEditorPath(stored));
  const view = renderWithFeedback(
    <>
      <Link to="/admin/menus">Leave</Link>
      <Link to={menuEditorPath(stored)}>Come back</Link>
      <Routes>
        <Route path="/admin/menus" element={<p>All menus</p>} />
        <Route path="/admin/menus/:id" element={<MenuEditPage />} />
        <Route path="/admin/menus/:id/bottles" element={<MenuBottleEditPage />} />
      </Routes>
    </>,
    { queryClient },
  );
  await screen.findByRole('button', { name: 'Remove Mojito from the menu' });
  const settled = () =>
    waitFor(() => expect(queryClient.isFetching() + queryClient.isMutating()).toBe(0));
  return { user, settled, ...view };
}

const hide = (name: string) => screen.getByRole('button', { name: `Visible, Hide ${name}` });
const moveUp = (name: string) => screen.getByRole('button', { name: `Move ${name} up` });
const applyAgain = () =>
  screen.findByRole('button', { name: /^Make (this change|these changes) again$/ });
const noConflict = () =>
  waitFor(() => expect(screen.queryByRole('group', { name: TITLE })).not.toBeInTheDocument());
const TITLE = 'This menu was changed elsewhere';
const conflict = () => screen.findByRole('group', { name: TITLE });
const upToDate = async () => {
  await screen.findByText('The page now shows its current state.');
  return conflict();
};
const statuses = () => writes.map(({ status }) => status);
const storedCocktails = () => stored.cocktails.map((item) => [item.cocktailId, item.isHidden]);

describe('a click on a menu that changed elsewhere', () => {
  it('shows the current state and what was not saved, and sends nothing by itself', async () => {
    const { user, container } = await openEditor();
    elsewhere.add(3);

    await user.click(hide('Mojito'));

    expect(await upToDate()).toHaveTextContent('Your last change was not saved: Hide Mojito.');
    // The title interrupts the reader; the refusal is not also a toast
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([TITLE, '']);
    // The cocktail added elsewhere, and the refused click undone
    expect(hide('Spritz')).toBeInTheDocument();
    expect(hide('Mojito')).toBeInTheDocument();
    expect(statuses()).toEqual([409]);
    expect(reads).toBe(2);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('makes the same click again on the current state, when asked', async () => {
    const { user } = await openEditor();
    elsewhere.add(3);
    await user.click(hide('Mojito'));

    await user.click(await applyAgain());

    await waitFor(() => expect(statuses()).toEqual([409, 200]));
    await noConflict();
    expect(writes[1]!.body.compositionVersion).toBe('v2');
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

  it('says so when the change is already made, and does not offer to make it again', async () => {
    const { user } = await openEditor();
    elsewhere.remove(1);

    await user.click(hide('Mojito'));

    expect(await upToDate()).toHaveTextContent('Already done, or no longer possible: Hide Mojito.');
    expect(screen.queryByRole('button', { name: /^Make/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep the current state' })).toBeInTheDocument();
  });

  it('keeps the draft, and waits for the current state, when it cannot be read', async () => {
    const { user } = await openEditor();
    const description = screen.getByRole('textbox', { name: 'Description' });
    await user.type(description, ' and more');
    elsewhere.add(3);
    failRead = () => errorResponse(429, 'Busy');

    await user.click(hide('Mojito'));

    await screen.findByText('This menu could not be refreshed. Your edits are still here.');
    expect(await conflict()).toHaveTextContent('The page does not show its current state yet.');
    expect(await applyAgain()).toBeDisabled();
    failRead = undefined;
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
    await i18n.changeLanguage('fr');

    const alert = await screen.findByRole('group', { name: 'Cette carte a été modifiée ailleurs' });
    expect(alert).toHaveTextContent(
      'Votre dernière modification n’a pas été enregistrée : Monter Negroni.',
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
  const ACTIONS = 'Hide Mojito, Move Negroni up, Add Daiquiri.';

  it('are each saved on top of the last one, without reading the menu in between', async () => {
    const { user } = await openEditor();

    await clickThreeTimes(user);

    await waitFor(() => expect(statuses()).toEqual([200, 200, 200]));
    expect(writes.map(({ body }) => body.compositionVersion)).toEqual(['v1', 'v2', 'v3']);
    await waitFor(() => expect(reads).toBe(2));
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

    expect(await upToDate()).toHaveTextContent(`Your last 3 changes were not saved: ${ACTIONS}`);
    expect(statuses()).toEqual([409, 409, 409]);

    // The menu changes once more before the admin answers
    elsewhere.remove(3);
    await user.click(await applyAgain());
    await waitFor(() => expect(writes).toHaveLength(6));
    expect(await upToDate()).toHaveTextContent(`Your last 3 changes were not saved: ${ACTIONS}`);

    await user.click(await applyAgain());
    await waitFor(() => expect(statuses().slice(6)).toEqual([200, 200, 200]));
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
    before.set(5, () => elsewhere.remove(3));

    await user.click(await applyAgain());

    await waitFor(() => expect(statuses().slice(3)).toEqual([200, 409, 409]));
    expect(await upToDate()).toHaveTextContent(
      'Your last 2 changes were not saved: Move Negroni up, Add Daiquiri.',
    );
    expect(screen.getByRole('button', { name: 'Hidden, Show Mojito' })).toBeInTheDocument();
  });
});

describe('the other lists of a menu', () => {
  beforeEach(() => {
    stored = {
      ...stored,
      type: 'APEROS',
      cocktails: [],
      bottles: [bottleEntry(1), bottleEntry(2)],
    };
  });

  it('makes a move of a bottle again among the bottles added since', async () => {
    const { user } = await openEditor();
    elsewhere.add(3);

    await user.click(moveUp('Negroni'));
    await user.click(await applyAgain());

    await waitFor(() => expect(statuses()).toEqual([409, 200]));
    expect(writes[1]!.body).toEqual({ ids: [2, 1, 3], compositionVersion: 'v2' });
  });

  it('makes a move of a section again', async () => {
    const { user } = await openEditor();
    elsewhere.add(3);

    await user.click(moveUp('Signatures'));
    expect(await upToDate()).toHaveTextContent('Move Signatures up');
    await user.click(await applyAgain());

    await waitFor(() => expect(statuses()).toEqual([409, 200]));
    expect(writes[1]!.body).toEqual({ sectionIds: [8, 7], compositionVersion: 'v2' });
  });

  it('saves a change of one bottle, then refuses a move made from the same outdated page', async () => {
    const { user } = await openEditor();
    elsewhere.add(3);
    const release = hold();

    await user.click(hide('Mojito'));
    await user.click(moveUp('Negroni'));
    release();

    expect(await upToDate()).toHaveTextContent('Your last change was not saved: Move Negroni up.');
    expect(stored.bottles.map(({ isHidden }) => isHidden)).toEqual([true, false, false]);
    expect(statuses()).toEqual([409]);
  });

  it('follows the version through its own changes: a quick move after one is accepted', async () => {
    const { user } = await openEditor();
    const release = hold();

    await user.click(hide('Mojito'));
    await user.click(moveUp('Negroni'));
    release();

    await waitFor(() => expect(statuses()).toEqual([200]));
    expect(writes[0]!.body).toEqual({ ids: [2, 1], compositionVersion: 'v2' });
  });

  it('follows its own synchronization, not a change made elsewhere before it', async () => {
    stored = { ...stored, slug: 'aperitifs' };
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
  expect(await screen.findByRole('alert')).toHaveTextContent('Read it again');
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
