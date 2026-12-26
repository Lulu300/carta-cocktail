import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addBottleToMenu,
  addCocktailToMenu,
  authHeader,
  cleanDatabase,
  compositionVersion,
  excludeBottleFromMenu,
  findSystemMenu,
  prisma,
  request,
  seedBottle,
  seedCategory,
  seedCocktail,
  seedMenu,
  seedMenuSection,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';

/**
 * Two admins, or two tabs, on the same menu (task C-76): the version of its composition, the
 * writes that require it and the ones that change it.
 */

beforeAll(async () => {
  await setupTestDatabase();
});
afterAll(async () => {
  await teardownTestDatabase();
});
beforeEach(async () => {
  await cleanDatabase();
  await seedRequiredData();
});

const STALE = {
  error:
    'This menu has changed since it was read, so nothing was saved. Read it again before changing it.',
  details: { reason: 'compositionVersionStale' },
};

function send(method: 'post' | 'put' | 'delete', url: string, body: object = {}, language = 'en') {
  return request[method](url).set(authHeader()).set('Accept-Language', language).send(body);
}

async function readMenu(menuId: number) {
  const res = await request.get(`/api/menus/${menuId}`).set(authHeader());
  expect(res.status).toBe(200);
  return res.body;
}

/** A published cocktail menu with one section, and three cocktails of which the first two are listed. */
async function seedCocktailMenu() {
  const menu = await seedMenu({ isPublic: true });
  const section = await seedMenuSection(menu.id, { name: 'Classics' });
  const cocktails = [];
  for (const name of ['Americano', 'Bramble', 'Clover Club']) {
    cocktails.push(await seedCocktail({ name }));
  }
  const [americano, bramble, cloverClub] = cocktails as [
    (typeof cocktails)[0],
    (typeof cocktails)[0],
    (typeof cocktails)[0],
  ];
  await addCocktailToMenu(menu.id, americano.id, { position: 0 });
  await addCocktailToMenu(menu.id, bramble.id, { position: 1 });
  return { menu, section, americano, bramble, cloverClub };
}

/** A menu with two sections and two bottles, each at positions 0 and 1. */
async function seedBottleMenu() {
  const menu = await seedMenu({ type: 'APEROS', isPublic: true });
  const sections = [];
  const entries = [];
  for (const position of [0, 1]) {
    sections.push(await seedMenuSection(menu.id, { name: `Section ${position}`, position }));
    const bottle = await seedBottle({ name: `Bottle ${position}`, isApero: true });
    entries.push(await addBottleToMenu(menu.id, bottle.id, { position }));
  }
  return { menu, sectionIds: sections.map(({ id }) => id), ids: entries.map(({ id }) => id) };
}

async function listedCocktails(menuId: number): Promise<number[]> {
  const rows = await prisma.menuCocktail.findMany({ where: { menuId }, orderBy: { id: 'asc' } });
  return rows.map((row) => row.cocktailId);
}

async function sortedIds(menuId: number): Promise<{ sectionIds: number[]; ids: number[] }> {
  const { sections, bottles } = await readMenu(menuId);
  const idsOf = (rows: { id: number }[]) => rows.map(({ id }) => id);
  return { sectionIds: idsOf(sections), ids: idsOf(bottles) };
}

describe('two replacements read from the same composition', () => {
  it('should refuse the second one and keep what the first one added', async () => {
    const { menu, americano, bramble, cloverClub } = await seedCocktailMenu();
    const [firstTab, secondTab] = [await readMenu(menu.id), await readMenu(menu.id)];

    const added = await send('put', `/api/menus/${menu.id}`, {
      compositionVersion: firstTab.compositionVersion,
      cocktails: [americano, bramble, cloverClub].map(({ id }) => ({ cocktailId: id })),
    });
    const hidden = await send('put', `/api/menus/${menu.id}`, {
      compositionVersion: secondTab.compositionVersion,
      cocktails: [{ cocktailId: americano.id, isHidden: true }, { cocktailId: bramble.id }],
    });

    expect(added.status).toBe(200);
    expect(hidden.status).toBe(409);
    expect(hidden.body).toEqual(STALE);
    const current = await readMenu(menu.id);
    expect(current.compositionVersion).toBe(added.body.composition.version);
    expect(
      current.cocktails.map((item: { cocktailId: number; isHidden: boolean }) => [
        item.cocktailId,
        item.isHidden,
      ]),
    ).toEqual([
      [americano.id, false],
      [bramble.id, false],
      [cloverClub.id, false],
    ]);

    // The same gesture, on the state read after the refusal
    const replayed = await send('put', `/api/menus/${menu.id}`, {
      compositionVersion: current.compositionVersion,
      cocktails: [
        { cocktailId: americano.id, isHidden: true },
        { cocktailId: bramble.id },
        { cocktailId: cloverClub.id },
      ],
    });
    expect(replayed.status).toBe(200);
    expect(await listedCocktails(menu.id)).toHaveLength(3);
  });

  it('should let only one of the simultaneous requests through', async () => {
    const { menu, americano, bramble, cloverClub } = await seedCocktailMenu();
    const version = await compositionVersion(menu.id);
    const lists = [[americano.id], [bramble.id], [cloverClub.id], []];

    const responses = await Promise.all(
      lists.map((ids) =>
        send('put', `/api/menus/${menu.id}`, {
          compositionVersion: version,
          cocktails: ids.map((cocktailId) => ({ cocktailId })),
        }),
      ),
    );

    const statuses = responses.map((res) => res.status);
    expect([...statuses].sort()).toEqual([200, 409, 409, 409]);
    expect(await listedCocktails(menu.id)).toEqual(lists[statuses.indexOf(200)]);
  });

  it('should refuse the other fields of an outdated request with its list', async () => {
    const { menu, americano } = await seedCocktailMenu();
    const { compositionVersion: version } = await readMenu(menu.id);
    await send('post', `/api/menu-sections/menu/${menu.id}/sections`, { name: 'New' });

    const res = await send('put', `/api/menus/${menu.id}`, {
      name: 'Renamed',
      compositionVersion: version,
      cocktails: [{ cocktailId: americano.id }],
    });

    expect(res.status).toBe(409);
    expect((await readMenu(menu.id)).name).toBe(menu.name);
  });
});

describe('two sorts read from the same composition', () => {
  const SORTS = [
    ['sections', 'sectionIds', (id: number) => `/api/menu-sections/menu/${id}/sections/reorder`],
    ['bottles', 'ids', (id: number) => `/api/menu-bottles/menu/${id}/reorder`],
  ] as const;

  it.each(SORTS)('should let only one of two simultaneous sorts of %s through', async (...sort) => {
    const [, field, url] = sort;
    const { menu, ...rows } = await seedBottleMenu();
    const version = await compositionVersion(menu.id);
    const orders = [rows[field], [...rows[field]].reverse()];

    const responses = await Promise.all(
      orders.map((order) =>
        send('post', url(menu.id), { [field]: order, compositionVersion: version }),
      ),
    );

    const statuses = responses.map((res) => res.status);
    expect([...statuses].sort()).toEqual([200, 409]);
    expect((await sortedIds(menu.id))[field]).toEqual(orders[statuses.indexOf(200)]);
  });

  it.each(SORTS)(
    'should refuse an outdated sort of %s even when its ids are still the ones of the menu',
    async (...sort) => {
      const [, field, url] = sort;
      const { menu, ...rows } = await seedBottleMenu();
      const version = await compositionVersion(menu.id);
      const reversed = [...rows[field]].reverse();
      const first = await send('post', url(menu.id), {
        [field]: reversed,
        compositionVersion: version,
      });

      const second = await send('post', url(menu.id), {
        [field]: rows[field],
        compositionVersion: version,
      });

      expect([first.status, second.status]).toEqual([200, 409]);
      expect(first.body.composition).toEqual({
        previousVersion: version,
        version: await compositionVersion(menu.id),
      });
      expect(second.body).toEqual(STALE);
      expect((await sortedIds(menu.id))[field]).toEqual(reversed);
    },
  );

  it.each(SORTS)(
    'should require the version for a sort of %s that changes nothing',
    async (...sort) => {
      const [, field, url] = sort;
      const { menu, ...rows } = await seedBottleMenu();
      const version = await compositionVersion(menu.id);

      const missing = await send('post', url(menu.id), { [field]: rows[field] });
      const stale = await send('post', url(menu.id), {
        [field]: rows[field],
        compositionVersion: 'initial-guess',
      });

      expect([missing.status, stale.status]).toEqual([400, 409]);
      expect(missing.body.details).toEqual({ reason: 'compositionVersionMissing' });
      expect(await compositionVersion(menu.id)).toBe(version);
    },
  );

  it('should tell a sort outdated by an addition or a deletion that the menu changed', async () => {
    const { menu, ids } = await seedBottleMenu();
    const version = await compositionVersion(menu.id);
    await send('delete', `/api/menu-bottles/${ids[0]}`);

    const res = await send('post', `/api/menu-bottles/menu/${menu.id}/reorder`, {
      ids: [ids[1], ids[0]],
      compositionVersion: version,
    });

    expect(res.status).toBe(409);
    expect(res.body).toEqual(STALE);
  });
});

describe('a replacement and a sort read from the same composition', () => {
  it('should refuse the list of cocktails after a sort of the sections, and the other way round', async () => {
    const { menu, section, americano } = await seedCocktailMenu();
    const other = await seedMenuSection(menu.id, { name: 'Signatures', position: 1 });
    const sort = (version: string) =>
      send('post', `/api/menu-sections/menu/${menu.id}/sections/reorder`, {
        sectionIds: [other.id, section.id],
        compositionVersion: version,
      });
    const replace = (version: string) =>
      send('put', `/api/menus/${menu.id}`, {
        compositionVersion: version,
        cocktails: [{ cocktailId: americano.id, menuSectionId: section.id }],
      });

    const first = await compositionVersion(menu.id);
    expect([(await sort(first)).status, (await replace(first)).status]).toEqual([200, 409]);
    const second = await compositionVersion(menu.id);
    expect([(await replace(second)).status, (await sort(second)).status]).toEqual([200, 409]);
  });

  it('should refuse a list that names a section deleted since, as outdated', async () => {
    const { menu, section, americano } = await seedCocktailMenu();
    const { compositionVersion: version } = await readMenu(menu.id);
    await send('delete', `/api/menu-sections/sections/${section.id}`);

    const res = await send('put', `/api/menus/${menu.id}`, {
      compositionVersion: version,
      cocktails: [{ cocktailId: americano.id, menuSectionId: section.id }],
    });

    expect(res.status).toBe(409);
    expect(res.body).toEqual(STALE);
    expect(await listedCocktails(menu.id)).toHaveLength(2);
  });
});

describe('the version a request must send', () => {
  it.each([
    ['en', /reload the page/],
    ['fr', /rechargez la page/],
  ])('should ask an old tab to reload, in %s', async (language, message) => {
    const { menu } = await seedCocktailMenu();

    for (const res of [
      await send('put', `/api/menus/${menu.id}`, { cocktails: [] }, language),
      await send(
        'post',
        `/api/menu-sections/menu/${menu.id}/sections/reorder`,
        { sectionIds: [] },
        language,
      ),
    ]) {
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(message);
      expect(res.body.error).toContain('compositionVersion');
      expect(res.body.details).toEqual({ reason: 'compositionVersionMissing' });
    }
    expect(await listedCocktails(menu.id)).toHaveLength(2);
  });

  it('should answer a conflict in French', async () => {
    const { menu } = await seedCocktailMenu();
    const body = { cocktails: [], compositionVersion: 'outdated' };

    const res = await send('put', `/api/menus/${menu.id}`, body, 'fr');

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/^Cette carte a changé depuis sa lecture/);
  });

  it.each([[''], [12], [null]])('should refuse %j as a version', async (version) => {
    const { menu } = await seedCocktailMenu();

    const res = await send('put', `/api/menus/${menu.id}`, {
      cocktails: [],
      compositionVersion: version,
    });

    expect(res.status).toBe(400);
    expect(await listedCocktails(menu.id)).toHaveLength(2);
  });

  it('should not ask for it to change the other fields, nor check it, nor change it', async () => {
    const { menu } = await seedCocktailMenu();
    const version = await compositionVersion(menu.id);

    const plain = await send('put', `/api/menus/${menu.id}`, { name: 'Renamed' });
    const outdated = await send('put', `/api/menus/${menu.id}`, {
      isPublic: false,
      compositionVersion: 'outdated',
    });

    expect([plain.status, outdated.status]).toEqual([200, 200]);
    expect(outdated.body).toMatchObject({ name: 'Renamed', isPublic: false });
    expect(await compositionVersion(menu.id)).toBe(version);
  });

  it('should not be answered by a publication, which would let an outdated list through', async () => {
    const { menu, americano, bramble } = await seedCocktailMenu();
    const outdated = await readMenu(menu.id);
    const list = (isHidden: boolean) => [
      { cocktailId: americano.id, isHidden },
      { cocktailId: bramble.id },
    ];
    const { compositionVersion: read } = outdated;
    const hidden = await send('put', `/api/menus/${menu.id}`, {
      compositionVersion: read,
      cocktails: list(true),
    });

    const published = await send('put', `/api/menus/${menu.id}`, { isPublic: true });
    const sentAgain = await send('put', `/api/menus/${menu.id}`, {
      compositionVersion: read,
      cocktails: list(false),
    });

    expect(hidden.body.composition).toEqual({
      previousVersion: read,
      version: await compositionVersion(menu.id),
    });
    expect(published.status).toBe(200);
    expect(JSON.stringify(published.body)).not.toContain(await compositionVersion(menu.id));
    expect(published.body).not.toHaveProperty('composition');
    expect([sentAgain.status, sentAgain.body]).toEqual([409, STALE]);
    expect((await readMenu(menu.id)).cocktails[0]).toMatchObject({ isHidden: true });
  });

  it('should still refuse outdated sorts after a publication', async () => {
    const { menu, sectionIds, ids } = await seedBottleMenu();
    const { compositionVersion: read } = await readMenu(menu.id);
    await send('put', `/api/menu-sections/sections/${sectionIds[0]}`, { name: 'Renamed' });

    await send('put', `/api/menus/${menu.id}`, { isPublic: false });
    const sorts = [
      await send('post', `/api/menu-sections/menu/${menu.id}/sections/reorder`, {
        compositionVersion: read,
        sectionIds: [...sectionIds].reverse(),
      }),
      await send('post', `/api/menu-bottles/menu/${menu.id}/reorder`, {
        compositionVersion: read,
        ids: [...ids].reverse(),
      }),
    ];

    expect(sorts.map(({ status, body }) => [status, body])).toEqual([
      [409, STALE],
      [409, STALE],
    ]);
    expect(await sortedIds(menu.id)).toEqual({ sectionIds, ids });
  });

  it('should answer 404 for an unknown menu, whatever the version', async () => {
    const body = { compositionVersion: 'any' };
    const responses = [
      await send('put', '/api/menus/9999', { ...body, cocktails: [] }),
      await send('post', '/api/menu-bottles/menu/9999/reorder', { ...body, ids: [] }),
      await send('post', '/api/menu-sections/menu/9999/sections/reorder', {
        ...body,
        sectionIds: [],
      }),
    ];
    expect(responses.map((res) => res.status)).toEqual([404, 404, 404]);
  });

  it('should keep the version when the request is refused for another reason', async () => {
    const { menu, ids } = await seedBottleMenu();
    await seedMenu({ slug: 'taken' });
    const version = await compositionVersion(menu.id);

    const responses = [
      await send('put', `/api/menus/${menu.id}`, {
        slug: 'taken',
        compositionVersion: version,
        bottles: [],
      }),
      await send('post', `/api/menu-bottles/menu/${menu.id}/reorder`, {
        ids: [ids[0]],
        compositionVersion: version,
      }),
    ];

    expect(responses.map((res) => res.status)).toEqual([409, 400]);
    expect(responses[0]!.body.details).not.toEqual(STALE.details);
    expect(await compositionVersion(menu.id)).toBe(version);
  });

  it('should keep the menu and its version when a list adds a cocktail deleted since', async () => {
    const { menu, americano, bramble, cloverClub } = await seedCocktailMenu();
    const version = await compositionVersion(menu.id);
    await send('delete', `/api/cocktails/${cloverClub.id}`);
    // The cocktail was not on the menu: its deletion does not make the list outdated
    expect(await compositionVersion(menu.id)).toBe(version);
    const replace = (ids: number[]) =>
      send('put', `/api/menus/${menu.id}`, {
        compositionVersion: version,
        cocktails: ids.map((cocktailId) => ({ cocktailId })),
      });

    const refused = await replace([bramble.id, americano.id, cloverClub.id]);

    expect(refused.status).toBe(400);
    // Nothing in the answer names the cocktail: a client cannot tell which change to drop
    expect(refused.body.details).toBeUndefined();
    expect(await listedCocktails(menu.id)).toEqual([americano.id, bramble.id]);
    expect(await compositionVersion(menu.id)).toBe(version);
    // The same version still saves the changes that can be made
    expect((await replace([bramble.id, americano.id])).status).toBe(200);
    expect(await listedCocktails(menu.id)).toEqual([bramble.id, americano.id]);
  });

  it('should be the one of a new menu right after its creation', async () => {
    const created = await send('post', '/api/menus', { name: 'Summer', slug: 'summer' });

    const res = await send('put', `/api/menus/${created.body.id}`, {
      compositionVersion: created.body.compositionVersion,
      cocktails: [],
    });

    expect([created.status, res.status]).toEqual([201, 200]);
    expect(res.body.composition).toEqual({
      previousVersion: created.body.compositionVersion,
      version: await compositionVersion(created.body.id),
    });
  });
});

/** A menu of every kind with a section and two bottles, one of them out of the system menu. */
async function seedForWrites() {
  const category = await seedCategory({ name: 'Bitters' });
  const aperitif = { categoryId: category.id, isApero: true };
  const listed = await seedBottle({ ...aperitif, name: 'Aperol' });
  const other = await seedBottle({ ...aperitif, name: 'Campari' });
  const excluded = await seedBottle({ ...aperitif, name: 'Suze' });
  const unchecked = await seedBottle({ categoryId: category.id, name: 'Fernet' });
  const personal = await seedMenu({ type: 'APEROS' });
  const system = await findSystemMenu('aperitifs');
  const cocktails = await seedMenu();
  const section = await seedMenuSection(personal.id);
  const cocktail = await seedCocktail();
  await addCocktailToMenu(cocktails.id, cocktail.id);
  const entry = await addBottleToMenu(personal.id, listed.id);
  await addBottleToMenu(system.id, listed.id);
  await addBottleToMenu(system.id, other.id);
  await excludeBottleFromMenu(system.id, excluded.id);
  await excludeBottleFromMenu(system.id, unchecked.id);
  return {
    ...{
      category,
      listed,
      other,
      excluded,
      unchecked,
      personal,
      system,
      cocktails,
      section,
      cocktail,
      entry,
    },
  };
}

type Seeded = Awaited<ReturnType<typeof seedForWrites>>;
type MenuName = 'personal' | 'system' | 'cocktails';
type Write = [
  name: string,
  changed: MenuName[],
  method: 'post' | 'put' | 'delete',
  url: (seeded: Seeded) => string,
  body?: (seeded: Seeded) => object,
];

async function versionsOf(seeded: Seeded): Promise<Record<MenuName, string>> {
  return {
    personal: await compositionVersion(seeded.personal.id),
    system: await compositionVersion(seeded.system.id),
    cocktails: await compositionVersion(seeded.cocktails.id),
  };
}

const entriesUrl = ({ personal }: Seeded) => `/api/menu-bottles/menu/${personal.id}/entries`;
const exclusionsUrl = ({ system }: Seeded) => `/api/menu-bottles/menu/${system.id}/exclusions`;

/** The writes of one item, which need no version. They answer the change of version. */
const TARGETED_WRITES: Write[] = [
  [
    'the creation of a section',
    ['personal'],
    'post',
    ({ personal }) => `/api/menu-sections/menu/${personal.id}/sections`,
    () => ({ name: 'New' }),
  ],
  [
    'the new name of a section',
    ['personal'],
    'put',
    ({ section }) => `/api/menu-sections/sections/${section.id}`,
    () => ({ name: 'Renamed' }),
  ],
  [
    'the deletion of a section',
    ['personal'],
    'delete',
    ({ section }) => `/api/menu-sections/sections/${section.id}`,
  ],
  [
    'the addition of a bottle',
    ['personal'],
    'post',
    () => '/api/menu-bottles',
    ({ personal, other }) => ({ menuId: personal.id, bottleId: other.id }),
  ],
  [
    'the change of a bottle',
    ['personal'],
    'put',
    ({ entry }) => `/api/menu-bottles/${entry.id}`,
    () => ({ isHidden: true }),
  ],
  [
    'the removal of a bottle',
    ['personal'],
    'delete',
    ({ entry }) => `/api/menu-bottles/${entry.id}`,
  ],
  [
    'the addition of several bottles',
    ['personal'],
    'post',
    entriesUrl,
    ({ other, excluded }) => ({ bottleIds: [other.id, excluded.id] }),
  ],
  [
    'the change of several bottles',
    ['personal'],
    'put',
    entriesUrl,
    ({ entry }) => ({ ids: [entry.id], isHidden: true }),
  ],
  [
    'the removal of several bottles',
    ['personal'],
    'post',
    (seeded) => `${entriesUrl(seeded)}/remove`,
    ({ entry }) => ({ ids: [entry.id] }),
  ],
  ['an exclusion', ['system'], 'post', exclusionsUrl, ({ listed }) => ({ bottleIds: [listed.id] })],
  [
    'the return of an excluded bottle',
    ['system'],
    'delete',
    (seeded) => `${exclusionsUrl(seeded)}/${seeded.excluded.id}`,
  ],
  [
    'the return of several excluded bottles',
    ['system'],
    'post',
    (seeded) => `${exclusionsUrl(seeded)}/restore`,
    ({ excluded }) => ({ bottleIds: [excluded.id] }),
  ],
];

/** The writes of the stock and of the recipes that also change menus. */
const INDIRECT_WRITES: Write[] = [
  [
    'the deletion of a cocktail',
    ['cocktails'],
    'delete',
    ({ cocktail }) => `/api/cocktails/${cocktail.id}`,
  ],
  [
    'the deletion of a bottle',
    ['personal', 'system'],
    'delete',
    ({ listed }) => `/api/bottles/${listed.id}?force=true`,
  ],
  [
    'the forced deletion of a category',
    ['personal', 'system'],
    'delete',
    ({ category }) => `/api/categories/${category.id}?force=true`,
  ],
  [
    'a bottle that becomes an aperitif',
    ['system'],
    'post',
    () => '/api/bottles',
    ({ category }) => ({
      name: 'Lillet',
      categoryId: category.id,
      capacityMl: 700,
      isApero: true,
    }),
  ],
  [
    'a bottle that is no longer an aperitif',
    ['personal', 'system'],
    'put',
    ({ listed }) => `/api/bottles/${listed.id}`,
    () => ({ isApero: false }),
  ],
];

/** The writes that leave every composition as it was. */
const NEUTRAL_WRITES: Write[] = [
  [
    'the level of a listed bottle',
    [],
    'put',
    ({ listed }) => `/api/bottles/${listed.id}`,
    () => ({ remainingPercent: 0 }),
  ],
  [
    'the update of a recipe',
    [],
    'put',
    ({ cocktail }) => `/api/cocktails/${cocktail.id}`,
    () => ({ name: 'Renamed' }),
  ],
  [
    'the deletion of a bottle no menu lists',
    [],
    'delete',
    ({ excluded }) => `/api/bottles/${excluded.id}`,
  ],
  [
    'the exclusion of a bottle already out',
    [],
    'post',
    exclusionsUrl,
    ({ excluded }) => ({ bottleIds: [excluded.id] }),
  ],
  [
    'the same name for a section',
    [],
    'put',
    ({ section }) => `/api/menu-sections/sections/${section.id}`,
    ({ section }) => ({ name: section.name, position: section.position }),
  ],
  [
    'no change to a section',
    [],
    'put',
    ({ section }) => `/api/menu-sections/sections/${section.id}`,
  ],
  [
    'the same state for a bottle',
    [],
    'put',
    ({ entry }) => `/api/menu-bottles/${entry.id}`,
    ({ entry }) => ({ position: entry.position, isHidden: false, menuSectionId: null }),
  ],
  [
    'the same state for several bottles',
    [],
    'put',
    entriesUrl,
    ({ entry }) => ({ ids: [entry.id], isHidden: false }),
  ],
  [
    'the return of an excluded bottle no longer checked for the menu',
    [],
    'delete',
    (seeded) => `${exclusionsUrl(seeded)}/${seeded.unchecked.id}`,
  ],
  [
    'a synchronization with nothing to do',
    [],
    'post',
    ({ system }) => `/api/menu-bottles/menu/${system.id}/sync`,
  ],
];

describe('the writes that change the version', () => {
  it.each([...TARGETED_WRITES, ...INDIRECT_WRITES, ...NEUTRAL_WRITES])(
    'should change the version of the menus it changes, and of no other: %s',
    async (_name, changed, method, url, body) => {
      const seeded = await seedForWrites();
      const before = await versionsOf(seeded);

      const res = await send(method, url(seeded), body?.(seeded));

      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
      const after = await versionsOf(seeded);
      const names = Object.keys(before) as MenuName[];
      expect(names.filter((name) => before[name] !== after[name]).sort()).toEqual(
        [...changed].sort(),
      );
    },
  );

  it.each(TARGETED_WRITES)(
    'should answer the version before and after: %s',
    async (_name, [changed], method, url, body) => {
      const seeded = await seedForWrites();
      const before = await versionsOf(seeded);

      const res = await send(method, url(seeded), body?.(seeded));

      expect(res.body.composition).toEqual({
        previousVersion: before[changed!],
        version: (await versionsOf(seeded))[changed!],
      });
    },
  );

  it('should change the version of a synchronized menu, and answer it', async () => {
    const system = await findSystemMenu('aperitifs');
    await seedBottle({ isApero: true });
    const previousVersion = await compositionVersion(system.id);

    const res = await send('post', `/api/menu-bottles/menu/${system.id}/sync`);

    const version = await compositionVersion(system.id);
    expect(version).not.toBe(previousVersion);
    expect(res.body).toMatchObject({ added: 1, composition: { previousVersion, version } });
  });

  it('should change the version of the system menu the bottles of an import join', async () => {
    const system = await findSystemMenu('aperitifs');
    const bottle = await seedBottle({ name: 'Aperol', isApero: true });
    const { body: file } = await request.get('/api/bottles/export').set(authHeader());
    await prisma.bottle.delete({ where: { id: bottle.id } });
    const { body: preview } = await request
      .post('/api/bottles/import/preview')
      .set(authHeader())
      .attach('file', Buffer.from(JSON.stringify(file)), 'bottles.json');
    const version = await compositionVersion(system.id);

    const res = await send('post', '/api/bottles/import/confirm', {
      payload: preview.payload,
      resolutions: {},
    });

    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(await prisma.menuBottle.count({ where: { menuId: system.id } })).toBe(1);
    expect(await compositionVersion(system.id)).not.toBe(version);
  });

  it('should keep a change of one item possible for a tab that missed the last ones', async () => {
    const { menu, ids } = await seedBottleMenu();
    await send('put', `/api/menu-bottles/${ids[0]}`, { isHidden: true });

    const res = await send('put', `/api/menu-bottles/${ids[1]}`, { isHidden: true });

    expect(res.status).toBe(200);
    const { bottles } = await readMenu(menu.id);
    expect(bottles.map((entry: { isHidden: boolean }) => entry.isHidden)).toEqual([true, true]);
  });
});

describe('what the public pages and the lists show', () => {
  it('should never show the version outside of the menu read by the admin', async () => {
    const { menu } = await seedCocktailMenu();

    const list = await request.get('/api/menus').set(authHeader());
    const publicList = await request.get('/api/public/menus');
    const publicMenu = await request.get(`/api/public/menus/${menu.slug}`);

    expect([list.status, publicList.status, publicMenu.status]).toEqual([200, 200, 200]);
    for (const { body } of [list, publicList, publicMenu]) {
      expect(JSON.stringify(body)).not.toContain('compositionVersion');
    }
  });

  it('should keep the date of the menu, which sorts the public list, on a change of an item', async () => {
    const { menu, ids } = await seedBottleMenu();
    const before = await prisma.menu.findUniqueOrThrow({ where: { id: menu.id } });

    await send('put', `/api/menu-bottles/${ids[0]}`, { isHidden: true });

    const after = await prisma.menu.findUniqueOrThrow({ where: { id: menu.id } });
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(after.compositionVersion).not.toBe(before.compositionVersion);
  });

  it('should give items at the same position one order, for the admin and for guests', async () => {
    const menu = await seedMenu({ type: 'APEROS', isPublic: true });
    const cocktailMenu = await seedMenu({ isPublic: true });
    for (const name of ['Zucca', 'Aperol', 'Martini']) {
      await seedMenuSection(menu.id, { name, position: 3 });
      const bottle = await seedBottle({ name, isApero: true });
      await addBottleToMenu(menu.id, bottle.id, { position: 3 });
      const cocktail = await seedCocktail({ name });
      await addCocktailToMenu(cocktailMenu.id, cocktail.id, { position: 3 });
    }
    const namesOf = (body: {
      sections: { name: string }[];
      bottles: { bottle: { name: string } }[];
      cocktails: { cocktail: { name: string } }[];
    }) => [
      body.sections.map(({ name }) => name),
      body.bottles.map(({ bottle }) => bottle.name),
      body.cocktails.map(({ cocktail }) => cocktail.name),
    ];
    const order = ['Zucca', 'Aperol', 'Martini'];

    for (const [seeded, expected] of [
      [menu, [order, order, []]],
      [cocktailMenu, [[], [], order]],
    ] as const) {
      const guest = await request.get(`/api/public/menus/${seeded.slug}`);
      expect(namesOf(await readMenu(seeded.id))).toEqual(expected);
      expect(namesOf(guest.body)).toEqual(expected);
    }
  });
});
