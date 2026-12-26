import { afterEach, beforeEach, expect } from 'vitest';
import { Link, Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { menuEditorPath } from '../components/admin/menus/bottleMenuType';
import MenuBottleEditPage from '../pages/admin/MenuBottleEditPage';
import MenuEditPage from '../pages/admin/MenuEditPage';
import type { MenuDetail } from '../types';
import {
  buildBottle,
  buildCocktail,
  buildMenu,
  buildMenuBottle,
  buildMenuCocktail,
  buildMenuSection,
} from './factories';
import { clearToasts, renderWithFeedback } from './feedback';
import { server } from './msw/server';
import { mockApiResponse, readJsonObject } from './msw/utils';
import { createTestQueryClient, screen, waitFor } from './test-utils';

/**
 * The editor of a menu that another tab changes (task C-76), for the tests of its conflicts. The
 * server below keeps the version of the composition as the real one does: a list made from an
 * outdated version is refused.
 */

const NAMES: Record<number, string> = { 1: 'Mojito', 2: 'Negroni', 3: 'Spritz', 4: 'Daiquiri' };
export const cocktailEntry = (id: number, isHidden = false) =>
  buildMenuCocktail({ id, menuId: 3, isHidden, cocktail: { name: NAMES[id] } });
const bottle = (id: number) => buildBottle({ id, name: NAMES[id], isApero: true });
export const bottleEntry = (id: number, isHidden = false) =>
  buildMenuBottle({ id, menuId: 3, isHidden, bottle: bottle(id) });

interface Failure {
  /** Whether the server saves the list all the same: only its answer is lost. */
  isSaved: boolean;
  answer: () => Response;
}

interface FakeApi {
  stored: MenuDetail;
  version: number;
  reads: number;
  /** The lists that reached the server, the ones still held included. */
  received: number;
  /** The requests that replace or sort a list, in order, with the status answered. */
  writes: { status: number; body: Record<string, unknown> }[];
  /** Runs once, before the server handles the write of this rank (from 1). */
  before: Map<number, () => void>;
  /** The writes, by rank, that fail for another reason than an outdated version. */
  failures: Map<number, Failure>;
  /** Cocktails deleted in another tab: a list that names one is refused, every time. */
  deletedCocktails: Set<number>;
  failRead?: () => Response;
  /** Holds every write until the test releases it: the clicks made meanwhile wait in the queue. */
  held?: Promise<void>;
}

export let api: FakeApi;

export function hold(): () => void {
  let release!: () => void;
  api.held = new Promise((resolve) => {
    release = resolve;
  });
  return release;
}

function store(changes: Partial<MenuDetail>) {
  api.version += 1;
  api.stored = { ...api.stored, ...changes, compositionVersion: `v${api.version}` };
}

/** Another tab, or a script, that changes the menu. */
export const elsewhere = {
  add: (id: number) =>
    store(
      api.stored.type === 'COCKTAILS'
        ? { cocktails: [...api.stored.cocktails, cocktailEntry(id)] }
        : { bottles: [...api.stored.bottles, bottleEntry(id)] },
    ),
  remove: (id: number) =>
    store({ cocktails: api.stored.cocktails.filter(({ cocktailId }) => cocktailId !== id) }),
  renameSection: (id: number, name: string) =>
    store({
      sections: api.stored.sections.map((item) => (item.id === id ? { ...item, name } : item)),
    }),
  removeSection: (id: number) =>
    store({ sections: api.stored.sections.filter((section) => section.id !== id) }),
};

/** Stores a complete list, unless the version it was made from is outdated. */
async function answerList(
  request: Request,
  apply: (body: Record<string, unknown>) => Partial<MenuDetail>,
) {
  const body = await readJsonObject(request);
  api.received += 1;
  await api.held;
  const rank = api.writes.length + 1;
  api.before.get(rank)?.();
  const failure = api.failures.get(rank);
  const previousVersion = api.stored.compositionVersion;
  if (failure) {
    const answer = failure.answer();
    api.writes.push({ status: answer.status, body });
    if (failure.isSaved) store(apply(body));
    return answer;
  }
  const isStale = body.compositionVersion !== previousVersion;
  api.writes.push({ status: isStale ? 409 : 200, body });
  if (isStale) {
    return HttpResponse.json(
      { error: 'Read it again', details: { reason: 'compositionVersionStale' } },
      { status: 409 },
    );
  }
  const { cocktails = [] } = body as { cocktails?: { cocktailId: number }[] };
  if (cocktails.some(({ cocktailId }) => api.deletedCocktails.has(cocktailId))) {
    // The real answer: it does not say which row is refused, nor why
    api.writes.at(-1)!.status = 400;
    return HttpResponse.json({ error: 'Invalid reference' }, { status: 400 });
  }
  store(apply(body));
  return HttpResponse.json(changed(previousVersion));
}

/** Answer of a write of the composition, once stored. */
const changed = (previousVersion: string) => ({
  message: 'OK',
  composition: { previousVersion, version: api.stored.compositionVersion },
});

function sorted<T extends { id: number }>(rows: T[], ids: unknown): T[] {
  return (ids as number[]).map((id) => rows.find((row) => row.id === id)!);
}

/** Bottles added or put back: at the end, each one with the id the server gives it. */
async function answerBottles(request: Request) {
  const { bottleIds } = await readJsonObject(request);
  await api.held;
  const previousVersion = api.stored.compositionVersion;
  store({
    bottles: [...api.stored.bottles, ...(bottleIds as number[]).map((id) => bottleEntry(id))],
  });
  return HttpResponse.json(changed(previousVersion));
}

export function setupConflictTests() {
  beforeEach(() => {
    api = {
      version: 1,
      reads: 0,
      received: 0,
      writes: [],
      before: new Map(),
      failures: new Map(),
      deletedCocktails: new Set(),
      stored: buildMenu({
        id: 3,
        slug: 'summer',
        description: 'Long drinks',
        compositionVersion: 'v1',
        sections: [
          buildMenuSection({ id: 7, menuId: 3, name: 'Classics', position: 0 }),
          buildMenuSection({ id: 8, menuId: 3, name: 'Signatures', position: 1 }),
        ],
        cocktails: [cocktailEntry(1), cocktailEntry(2)],
      }),
    };
    mockApiResponse(
      'get',
      '/api/cocktails',
      [1, 2, 3, 4].map((id) => buildCocktail({ id, name: NAMES[id] })),
    );
    mockApiResponse('get', '/api/bottles', [1, 2, 3, 4].map(bottle));
    server.use(
      http.get('/api/menus/3', () => {
        api.reads += 1;
        return api.failRead?.() ?? HttpResponse.json(api.stored);
      }),
      http.put('/api/menus/3', ({ request }) =>
        answerList(request, ({ cocktails }) => ({
          cocktails: (
            cocktails as { cocktailId: number; isHidden: boolean; menuSectionId: number | null }[]
          ).map(({ cocktailId, isHidden, menuSectionId }) => ({
            ...cocktailEntry(cocktailId, isHidden),
            menuSectionId,
          })),
        })),
      ),
      http.post('/api/menu-sections/menu/3/sections/reorder', ({ request }) =>
        answerList(request, ({ sectionIds }) => ({
          sections: sorted(api.stored.sections, sectionIds),
        })),
      ),
      http.post('/api/menu-bottles/menu/3/reorder', ({ request }) =>
        answerList(request, ({ ids }) => ({ bottles: sorted(api.stored.bottles, ids) })),
      ),
      http.post('/api/menu-bottles/menu/3/entries', ({ request }) => answerBottles(request)),
      http.post('/api/menu-bottles/menu/3/exclusions/restore', ({ request }) =>
        answerBottles(request),
      ),
      http.put('/api/menu-bottles/menu/3/entries', async ({ request }) => {
        const { ids, isHidden } = await readJsonObject(request);
        await api.held;
        const previousVersion = api.stored.compositionVersion;
        store({
          bottles: api.stored.bottles.map((entry) =>
            (ids as number[]).includes(entry.id)
              ? { ...entry, isHidden: isHidden === true }
              : entry,
          ),
        });
        return HttpResponse.json(changed(previousVersion));
      }),
      http.post('/api/menu-bottles/menu/3/sync', async () => {
        await api.held;
        const previousVersion = api.stored.compositionVersion;
        elsewhere.add(3);
        return HttpResponse.json({ ...changed(previousVersion), added: 1, removed: 0 });
      }),
    );
  });
  afterEach(clearToasts);
}

/** A personal menu of the bottles 1 and 2, or the system menu of aperitifs. */
export function storeBottleMenu(slug = 'summer') {
  api.stored = {
    ...api.stored,
    slug,
    type: 'APEROS',
    cocktails: [],
    bottles: [bottleEntry(1), bottleEntry(2)],
  };
}

export async function openEditor() {
  const user = userEvent.setup();
  const queryClient = createTestQueryClient();
  window.history.pushState({}, '', menuEditorPath(api.stored));
  const view = renderWithFeedback(
    <>
      <Link to="/admin/menus">Leave</Link>
      <Link to="/admin/menus/4">Other menu</Link>
      <Link to={menuEditorPath(api.stored)}>Come back</Link>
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

export const TITLE = 'This menu was changed elsewhere';
export const hide = (name: string) => screen.getByRole('button', { name: `Visible, Hide ${name}` });
export const moveUp = (name: string) => screen.getByRole('button', { name: `Move ${name} up` });
export const applyAgain = () =>
  screen.findByRole('button', { name: /^Make (this change|these changes) again$/ });
export const noConflict = () =>
  waitFor(() => expect(screen.queryByRole('group', { name: TITLE })).not.toBeInTheDocument());
export const conflict = () => screen.findByRole('group', { name: TITLE });
export const upToDate = async () => {
  await screen.findByText('The page now shows its current state.');
  return conflict();
};
export const statuses = () => api.writes.map(({ status }) => status);
export const storedCocktails = () =>
  api.stored.cocktails.map((item) => [item.cocktailId, item.isHidden]);
