import type { Route } from '@playwright/test';
import { expect, test as base, type APIRequestContext, type Page } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, adminToken, uniqueName } from '../support/api';

interface Signal {
  fired: Promise<void>;
  fire: () => void;
  fail: (reason: unknown) => void;
}

function signal(): Signal {
  let fire = () => {};
  let fail: Signal['fail'] = () => {};
  const fired = new Promise<void>((resolve, reject) => {
    fire = resolve;
    fail = reject;
  });
  // The test may not await this one: its rejection must not go unobserved
  fired.catch(() => {});
  return { fired, fire, fail };
}

/** An answer to the service worker that arrives when the test says so. */
interface HeldAnswer {
  /** Resolves once the worker has asked and the answer is ready, still unsent. */
  asked: Promise<void>;
  /** Sends the answer and waits until it is on its way to the worker. */
  release: () => Promise<void>;
}

/**
 * The service worker's requests for one path. They reach the server as usual, except those
 * whose answer the test holds. Page requests still go through sw.js.
 */
interface WorkerRequests {
  readonly count: number;
  /** Holds the answer to the next request: the server's, or an error of `status`. */
  holdNext: (status?: number) => HeldAnswer;
  /** Removes the route: an offline check needs the real network. */
  stop: () => Promise<void>;
  start: () => Promise<void>;
}

const test = base.extend<{ workerRequests: (path: string) => Promise<WorkerRequests> }>({
  workerRequests: async ({ context }, use) => {
    const gates: Signal[] = [];
    const failures: unknown[] = [];
    await use(async (path) => {
      const pattern = `**${path}`;
      const queue: { status?: number; asked: Signal; gate: Signal; sent: Signal }[] = [];
      let count = 0;
      const handle = async (route: Route) => {
        if (!route.request().serviceWorker()) return route.fallback();
        count += 1;
        const held = queue.shift();
        if (!held) return route.continue();
        try {
          const answer = held.status
            ? {
                status: held.status,
                contentType: 'application/json',
                body: JSON.stringify({ error: 'Transient error' }),
              }
            : { response: await route.fetch() };
          held.asked.fire();
          await held.gate.fired;
          await route.fulfill(answer);
          held.sent.fire();
        } catch (error) {
          // The waits end with the cause, and the worker's request does not stay open
          held.asked.fail(error);
          held.sent.fail(error);
          failures.push(error);
          await route.abort().catch(() => {});
        }
      };
      await context.route(pattern, handle);
      return {
        get count() {
          return count;
        },
        holdNext: (status) => {
          const held = { status, asked: signal(), gate: signal(), sent: signal() };
          queue.push(held);
          gates.push(held.gate);
          return {
            asked: held.asked.fired,
            release: () => {
              held.gate.fire();
              return held.sent.fired;
            },
          };
        },
        stop: () => context.unroute(pattern, handle),
        start: async () => {
          await context.route(pattern, handle);
        },
      };
    });
    // Runs after a failure too: nothing stays held and no route outlives the test
    gates.forEach((gate) => gate.fire());
    await context.unrouteAll({ behavior: 'wait' });
    // Also when the test awaited neither wait: a failed answer must not pass unnoticed
    if (failures.length > 0) throw failures[0];
  },
});

/**
 * Listens for the service worker's next update of `path`. The function it returns resolves as
 * soon as the page has received the message, which says nothing yet about what it renders.
 */
async function listenForUpdate(page: Page, path: string) {
  const listener = await page.evaluateHandle(
    (targetPath) => ({
      received: new Promise<{ seq?: string }>((resolve) => {
        const handler = (event: MessageEvent) => {
          if (event.data?.type === 'carta:public-updated' && event.data?.path === targetPath) {
            navigator.serviceWorker.removeEventListener('message', handler);
            resolve(event.data as { seq?: string });
          }
        };
        navigator.serviceWorker.addEventListener('message', handler);
      }),
    }),
    path,
  );
  // Bounded like an assertion: a missing message is named instead of timing the test out
  return () =>
    listener.evaluate(
      ({ received }, targetPath) =>
        Promise.race([
          received,
          new Promise<never>((_, reject) => {
            const error = new Error(`No carta:public-updated for ${targetPath} within 5 s`);
            setTimeout(() => reject(error), 5000);
          }),
        ]),
      path,
    );
}

async function replaceMenuCocktails(
  request: APIRequestContext,
  menuId: number,
  cocktailIds: number[],
): Promise<void> {
  const headers = { Authorization: `Bearer ${adminToken()}` };
  // A new list is only accepted with the version of the menu it replaces (C-76)
  const read = await request.get(`/api/menus/${menuId}`, { headers });
  expect(read.ok(), `GET /api/menus/${menuId}: ${read.status()}`).toBe(true);
  const { compositionVersion } = (await read.json()) as { compositionVersion: string };
  const response = await request.put(`/api/menus/${menuId}`, {
    headers,
    data: { compositionVersion, cocktails: cocktailIds.map((cocktailId) => ({ cocktailId })) },
  });
  expect(response.ok(), `PUT /api/menus/${menuId}: ${response.status()}`).toBe(true);
}

test('a guest can revisit the menu and recipe offline after they become stale', async ({
  page,
  context,
  request,
}) => {
  const cocktailName = uniqueName('Americano');
  const api = new AdminApi(request);
  const cocktail = await api.createCocktail(cocktailName, 'cl');
  const menuName = uniqueName('Offline');
  const menu = await api.createPublicMenu(menuName, [cocktail.id]);
  const menuData = `/api/public/menus/${menu.slug}`;
  const recipeData = `/api/public/cocktails/${cocktail.id}`;

  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(cocktailName)).toBeVisible();

  // The service worker takes control, then keeps the menu data the page loaded before it existed
  await page.evaluate(() => navigator.serviceWorker.ready);
  const waitForCache = (path: string) =>
    expect
      .poll(() => page.evaluate(async (url) => (await caches.match(url)) !== undefined, path))
      .toBe(true);
  await waitForCache(menuData);
  const recipe = page.getByRole('link', { name: cocktailName });
  await recipe.click();
  const heading = page.getByRole('heading', { level: 1, name: cocktailName });
  await expect(heading).toBeVisible();
  await waitForCache(recipeData);
  await waitForCache('/api/public/units');

  await context.setOffline(true);
  await page.clock.setFixedTime(Date.now() + 6 * 60_000);
  const menuResponse = page.waitForResponse(menuData);
  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  expect((await menuResponse).status()).toBe(200);
  await expect(recipe).toBeVisible();
  const recipeResponse = page.waitForResponse(recipeData);
  await recipe.click();
  expect((await recipeResponse).status()).toBe(200);
  await expect(heading).toBeVisible();

  // The quantities of a round are computed on the page, in every unit
  await page.getByRole('spinbutton', { name: 'Number of glasses' }).fill('4');
  await page.getByRole('button', { name: '4 cl' }).click();
  await page.getByRole('button', { name: '40 ml' }).click();
  await expect(page.getByRole('term')).toHaveText('40 ml');

  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  await expect(recipe).toBeVisible();
  await page.reload();
  await expect(page.getByText(cocktailName)).toBeVisible();
});

test('a slow network shows the 3 s fallback then refreshes in place, applies 404, keeps 503 and isolates slugs and admin', async ({
  page,
  context,
  request,
  browser,
  workerRequests,
}) => {
  const api = new AdminApi(request);
  const oldName = uniqueName('SlowOld');
  const freshName = uniqueName('SlowFresh');
  const otherCocktailName = uniqueName('OtherDrink');
  const oldCocktail = await api.createCocktail(oldName, 'cl');
  const freshCocktail = await api.createCocktail(freshName, 'cl');
  const otherCocktail = await api.createCocktail(otherCocktailName, 'cl');
  const menuName = uniqueName('SlowMenu');
  const otherMenuName = uniqueName('OtherMenu');
  const menu = await api.createPublicMenu(menuName, [oldCocktail.id]);
  const otherMenu = await api.createPublicMenu(otherMenuName, [otherCocktail.id]);
  const menuData = `/api/public/menus/${menu.slug}`;
  const otherMenuData = `/api/public/menus/${otherMenu.slug}`;

  const waitForCachedStatus = (path: string, status: number) =>
    expect
      .poll(() => page.evaluate(async (url) => (await caches.match(url))?.status, path))
      .toBe(status);

  // Warm the service worker cache on both menus
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await waitForCachedStatus(menuData, 200);
  await page.goto(`/menu/${otherMenu.slug}`);
  await expect(page.getByText(otherCocktailName)).toBeVisible();
  await waitForCachedStatus(otherMenuData, 200);

  const menuRequests = await workerRequests(menuData);

  // 1. Late 200 after the 3 s fallback updates the active view without a second request
  await replaceMenuCocktails(request, menu.id, [freshCocktail.id]);
  const late200 = menuRequests.holdNext();
  const startedAt = Date.now();
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  expect(Date.now() - startedAt).toBeGreaterThanOrEqual(2800);
  await late200.release();
  await expect(page.getByText(freshName)).toBeVisible();
  await expect(page.getByText(oldName)).toHaveCount(0);
  expect(menuRequests.count).toBe(1);

  // 2. Navigating to another slug in the same SPA before a late response arrives never overwrites it
  await replaceMenuCocktails(request, menu.id, [oldCocktail.id]);
  const lateForLeftMenu = menuRequests.holdNext();
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(freshName)).toBeVisible();
  await page.getByRole('banner').getByRole('link').first().click();
  await page.getByRole('link', { name: otherMenuName }).click();
  await expect(page.getByText(otherCocktailName)).toBeVisible();
  const leftMenuUpdated = await listenForUpdate(page, menuData);
  await lateForLeftMenu.release();
  await leftMenuUpdated();
  // Received is not rendered: two frames give the page a chance to render what the message
  // changed. A render deferred further would still escape.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  // Wait until the service worker has actually updated Cache Storage before checking the active slug
  await expect
    .poll(() =>
      page.evaluate(async (url) => {
        const res = await caches.match(url);
        const body =
          res?.status === 200
            ? ((await res.json()) as { cocktails?: { cocktail?: { name?: string } }[] })
            : null;
        return body?.cocktails?.map((item) => item.cocktail?.name) ?? [];
      }, menuData),
    )
    .toEqual([oldName]);
  await expect(page.getByText(otherCocktailName)).toBeVisible();
  await expect(page.getByText(oldName)).toHaveCount(0);
  expect(menuRequests.count).toBe(2);

  // 3. A late transient 503 keeps the 3 s fallback visible and leaves the 200 cache intact
  const late503 = menuRequests.holdNext(503);
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  await late503.release();
  // Give the SW time to run cacheWillUpdate (rejecting 503) and ensure the fallback remains intact
  await page.waitForTimeout(200);
  await expect(page.getByText(oldName)).toBeVisible();
  await waitForCachedStatus(menuData, 200);
  expect(menuRequests.count).toBe(3);

  // 4. An older 200 finishing out of order after a newer 404 in a second tab updates BOTH tabs and never revives the cache
  const older200 = menuRequests.holdNext();
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  // The held answer is the published menu only if the server gave it before the withdrawal
  await older200.asked;
  await api.setMenuPublished(menu.id, false);
  const secondTab = await context.newPage();
  await secondTab.goto(`/menu/${menu.slug}`);
  await expect(secondTab.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  // First tab (which was showing the 3 s fallback) must also switch to Not Found immediately
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  await expect(page.getByText(oldName)).toHaveCount(0);
  await waitForCachedStatus(menuData, 404);
  await older200.release();
  // Wait for the SW to finish processing the released older 200, then verify offline reload stays 404
  await page.waitForTimeout(200);
  await waitForCachedStatus(menuData, 404);
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  await expect(secondTab.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  expect(menuRequests.count).toBe(5);
  await menuRequests.stop();
  await context.setOffline(true);
  await secondTab.reload();
  await expect(secondTab.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  await expect(secondTab.getByText(oldName)).toHaveCount(0);
  await secondTab.close();
  await context.setOffline(false);
  await menuRequests.start();

  // 5. A late 404 after a cached 200 fallback replaces the view with Not Found; admin preview stays isolated
  await api.setMenuPublished(menu.id, true);
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  await waitForCachedStatus(menuData, 200);
  await api.setMenuPublished(menu.id, false);
  const late404 = menuRequests.holdNext();
  const beforeStep5 = menuRequests.count;
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  await late404.release();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  await expect(page.getByText(oldName)).toHaveCount(0);
  await waitForCachedStatus(menuData, 404);
  expect(menuRequests.count - beforeStep5).toBe(1);

  const admin = await browser.newContext({ storageState: ADMIN_STATE_FILE });
  const preview = await admin.newPage();
  await preview.goto(`/menu/${menu.slug}`);
  await expect(preview.getByRole('main').getByRole('status')).toContainText(
    'Preview: this menu is not published',
  );
  await expect(preview.getByText(oldName)).toBeVisible();
  await admin.close();
});

test('reconnecting after a real outage refreshes once without cancellation and denied serviceWorker stays safe', async ({
  page,
  context,
  request,
  browser,
}) => {
  const api = new AdminApi(request);
  const beforeName = uniqueName('BeforeDrop');
  const afterName = uniqueName('AfterDrop');
  const beforeCocktail = await api.createCocktail(beforeName, 'cl');
  const afterCocktail = await api.createCocktail(afterName, 'cl');
  const menuName = uniqueName('ReconnectMenu');
  const menu = await api.createPublicMenu(menuName, [beforeCocktail.id]);
  const menuData = `/api/public/menus/${menu.slug}`;

  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(beforeName)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => page.evaluate(async (url) => (await caches.match(url))?.status, menuData))
    .toBe(200);

  await context.setOffline(true);
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(beforeName)).toBeVisible();

  await replaceMenuCocktails(request, menu.id, [afterCocktail.id]);
  const reconnectPageRequests: string[] = [];
  const reconnectFailed: string[] = [];
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === menuData) reconnectPageRequests.push(req.url());
  });
  page.on('requestfailed', (req) => {
    if (new URL(req.url()).pathname === menuData) reconnectFailed.push(req.url());
  });
  await context.setOffline(false);
  await expect(page.getByText(afterName)).toBeVisible();
  await expect(page.getByText(beforeName)).toHaveCount(0);
  expect(reconnectPageRequests).toHaveLength(1);
  expect(reconnectFailed).toHaveLength(0);

  // Returning within 5 minutes reuses the fresh cache without another request
  await page.getByRole('banner').getByRole('link').first().click();
  await page.getByRole('link', { name: menuName }).click();
  await expect(page.getByText(afterName)).toBeVisible();
  expect(reconnectPageRequests).toHaveLength(1);

  // A browser denying navigator.serviceWorker access still loads the guest menu cleanly
  const restricted = await browser.newContext();
  const restrictedPage = await restricted.newPage();
  let pageErrors = 0;
  restrictedPage.on('pageerror', () => {
    pageErrors += 1;
  });
  await restrictedPage.addInitScript(() => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      get() {
        throw new DOMException('Service worker access denied', 'SecurityError');
      },
    });
  });
  await restrictedPage.goto(`/menu/${menu.slug}`);
  await expect(restrictedPage.getByText(afterName)).toBeVisible();
  expect(pageErrors).toBe(0);
  await restricted.close();
});

test('a service worker still offline when the page reconnects refreshes the view by itself', async ({
  page,
  context,
  request,
}) => {
  const api = new AdminApi(request);
  const beforeName = uniqueName('BeforeLag');
  const afterName = uniqueName('AfterLag');
  const beforeCocktail = await api.createCocktail(beforeName, 'cl');
  const afterCocktail = await api.createCocktail(afterName, 'cl');
  const menu = await api.createPublicMenu(uniqueName('LagMenu'), [beforeCocktail.id]);
  const menuData = `/api/public/menus/${menu.slug}`;

  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(beforeName)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => page.evaluate(async (url) => (await caches.match(url))?.status, menuData))
    .toBe(200);

  // The page and the worker do not see the network come back together: hold the worker's
  // requests offline until the page has received the answer to its own read.
  let isWorkerOffline = true;
  let failed = 0;
  let sent = 0;
  await context.route(`**${menuData}`, async (route) => {
    if (!route.request().serviceWorker()) {
      await route.fallback();
    } else if (isWorkerOffline) {
      failed += 1;
      await route.abort('internetdisconnected');
    } else {
      sent += 1;
      await route.continue();
    }
  });
  let pageReads = 0;
  page.on('request', (req) => {
    if (!req.serviceWorker() && new URL(req.url()).pathname === menuData) pageReads += 1;
  });
  const reconnectPageOnly = async () => {
    pageReads = 0;
    sent = 0;
    const answer = page.waitForResponse(
      (res) => !res.request().serviceWorker() && new URL(res.url()).pathname === menuData,
    );
    await context.setOffline(false);
    expect((await answer).headers()['x-carta-sw-fallback']).toBe('1');
    isWorkerOffline = false;
  };

  // A lasting outage keeps the fallback, without another request past the first two retry delays
  await context.setOffline(true);
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(beforeName)).toBeVisible();
  await page.waitForTimeout(2300);
  await expect(page.getByText(beforeName)).toBeVisible();
  expect({ pageReads, failed, sent }).toEqual({ pageReads: 1, failed: 1, sent: 0 });

  // The new menu shows although the page's only read got the fallback
  await replaceMenuCocktails(request, menu.id, [afterCocktail.id]);
  await reconnectPageOnly();
  await expect(page.getByText(afterName)).toBeVisible();
  await expect(page.getByText(beforeName)).toHaveCount(0);
  expect({ pageReads, sent }).toEqual({ pageReads: 1, sent: 1 });

  // Same delay, but the menu was withdrawn during the outage
  await context.setOffline(true);
  isWorkerOffline = true;
  await page.reload();
  await expect(page.getByText(afterName)).toBeVisible();
  await api.setMenuPublished(menu.id, false);
  await reconnectPageOnly();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  await expect(page.getByText(afterName)).toHaveCount(0);
  expect({ pageReads, sent }).toEqual({ pageReads: 1, sent: 1 });
});

test('reopening a fallback menu keeps a newer direct 404 or 200 over an older late 200', async ({
  page,
  request,
  workerRequests,
}) => {
  const api = new AdminApi(request);
  const oldName = uniqueName('RaceOld');
  const freshName = uniqueName('RaceFresh');
  const oldCocktail = await api.createCocktail(oldName, 'cl');
  const freshCocktail = await api.createCocktail(freshName, 'cl');
  const menuName = uniqueName('RaceMenu');
  const menu = await api.createPublicMenu(menuName, [oldCocktail.id]);
  const menuData = `/api/public/menus/${menu.slug}`;

  const waitForCachedStatus = (status: number) =>
    expect
      .poll(() => page.evaluate(async (url) => (await caches.match(url))?.status, menuData))
      .toBe(status);

  // Warm the service worker cache with oldName
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await waitForCachedStatus(200);

  const menuRequests = await workerRequests(menuData);

  const parseSwSeq = (raw: string | undefined): { epoch: string; seq: number } => {
    expect(raw, 'expected X-Carta-Sw-Seq header from service worker').toBeDefined();
    const sep = raw!.lastIndexOf(':');
    expect(sep).toBeGreaterThan(0);
    return { epoch: raw!.slice(0, sep), seq: Number(raw!.slice(sep + 1)) };
  };

  // Case 1: Request 1 falls back at 3 s -> open recipe -> return (Request 2 in flight, direct 404)
  // Request 1's older 200 arrives during Request 2, then Request 2's direct 404 finishes: 404 must win.
  const req1a = menuRequests.holdNext();
  const res1aPromise = page.waitForResponse((res) => new URL(res.url()).pathname === menuData);
  const startedA = Date.now();
  await page.goto(`/menu/${menu.slug}`);
  const res1a = await res1aPromise;
  expect(res1a.headers()['x-carta-sw-fallback']).toBe('1');
  await expect(page.getByText(oldName)).toBeVisible();
  expect(Date.now() - startedA).toBeGreaterThanOrEqual(2800);
  await req1a.asked;

  await page.getByRole('link', { name: oldName }).click();
  await expect(page.getByRole('heading', { level: 1, name: oldName })).toBeVisible();
  await api.setMenuPublished(menu.id, false);

  const req2a = menuRequests.holdNext();
  const updated1a = await listenForUpdate(page, menuData);
  const res2aPromise = page.waitForResponse((res) => new URL(res.url()).pathname === menuData);
  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  await req2a.asked;

  // Release older 200 from Request 1 while Request 2 (404) is still in flight
  await req1a.release();
  const upd1a = await updated1a();

  // Now release Request 2's direct 404: verify the page received a direct SW 404 with a newer seq
  await req2a.release();
  const res2a = await res2aPromise;
  expect(res2a.status()).toBe(404);
  expect(res2a.headers()['x-carta-sw-fallback']).toBeUndefined();
  const seq1a = parseSwSeq(upd1a.seq);
  const seq2a = parseSwSeq(res2a.headers()['x-carta-sw-seq']);
  expect(seq2a.epoch).toBe(seq1a.epoch);
  expect(seq2a.seq).toBeGreaterThan(seq1a.seq);
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  await expect(page.getByText(oldName)).toHaveCount(0);
  await waitForCachedStatus(404);

  // Case 2: Same race with a newer direct 200 instead of 404
  await api.setMenuPublished(menu.id, true);
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  await waitForCachedStatus(200);

  const req1b = menuRequests.holdNext();
  const res1bPromise = page.waitForResponse((res) => new URL(res.url()).pathname === menuData);
  const startedB = Date.now();
  await page.goto(`/menu/${menu.slug}`);
  const res1b = await res1bPromise;
  expect(res1b.headers()['x-carta-sw-fallback']).toBe('1');
  await expect(page.getByText(oldName)).toBeVisible();
  expect(Date.now() - startedB).toBeGreaterThanOrEqual(2800);
  await req1b.asked;

  await page.getByRole('link', { name: oldName }).click();
  await expect(page.getByRole('heading', { level: 1, name: oldName })).toBeVisible();
  await replaceMenuCocktails(request, menu.id, [freshCocktail.id]);

  const req2b = menuRequests.holdNext();
  const updated1b = await listenForUpdate(page, menuData);
  const res2bPromise = page.waitForResponse((res) => new URL(res.url()).pathname === menuData);
  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  await req2b.asked;

  await req1b.release();
  const upd1b = await updated1b();

  await req2b.release();
  const res2b = await res2bPromise;
  expect(res2b.status()).toBe(200);
  expect(res2b.headers()['x-carta-sw-fallback']).toBeUndefined();
  const seq1b = parseSwSeq(upd1b.seq);
  const seq2b = parseSwSeq(res2b.headers()['x-carta-sw-seq']);
  expect(seq2b.epoch).toBe(seq1b.epoch);
  expect(seq2b.seq).toBeGreaterThan(seq1b.seq);
  await expect(page.getByText(freshName)).toBeVisible();
  await expect(page.getByText(oldName)).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(async (url) => {
        const res = await caches.match(url);
        const body =
          res?.status === 200
            ? ((await res.json()) as { cocktails?: { cocktail?: { name?: string } }[] })
            : null;
        return body?.cocktails?.map((item) => item.cocktail?.name) ?? [];
      }, menuData),
    )
    .toEqual([freshName]);

  // Reopening within 5 minutes reuses the fresh cache without sending another SW fetch
  const countAfterDirect200 = menuRequests.count;
  await page.getByRole('link', { name: freshName }).click();
  await expect(page.getByRole('heading', { level: 1, name: freshName })).toBeVisible();
  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  await expect(page.getByText(freshName)).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(250);
  expect(menuRequests.count).toBe(countAfterDirect200);
});
