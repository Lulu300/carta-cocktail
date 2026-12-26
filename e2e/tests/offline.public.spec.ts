import { expect, test, type APIRequestContext } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, adminToken, uniqueName } from '../support/api';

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

  let delayMs = 0;
  let failStatus: number | null = null;
  let holdNextResponse = false;
  let swFetchCount = 0;
  let releasePending = () => {};
  let pendingDone = Promise.resolve();
  let releaseHeld = () => {};
  let heldDone = Promise.resolve();

  // Delay ONLY requests issued by the service worker so page requests still go through sw.js.
  const routeHandler = async (route: Parameters<Parameters<typeof context.route>[1]>[0]) => {
    if (!route.request().serviceWorker()) {
      await route.fallback();
      return;
    }
    swFetchCount += 1;
    if (holdNextResponse) {
      holdNextResponse = false;
      const response = await route.fetch();
      const gate = new Promise<void>((resolve) => {
        releaseHeld = resolve;
      });
      heldDone = (async () => {
        await gate;
        await route.fulfill({ response });
      })();
      return;
    }
    const waitMs = delayMs;
    const statusOverride = failStatus;
    pendingDone = new Promise<void>((resolve) => {
      releasePending = resolve;
    });
    try {
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      if (statusOverride !== null) {
        await route.fulfill({
          status: statusOverride,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Transient error' }),
        });
        return;
      }
      await route.continue();
    } finally {
      releasePending();
    }
  };
  await context.route(`**${menuData}`, routeHandler);

  // 1. Late 200 after the 3 s fallback updates the active view without a second request
  await replaceMenuCocktails(request, menu.id, [freshCocktail.id]);
  delayMs = 3500;
  const startedAt = Date.now();
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  expect(Date.now() - startedAt).toBeGreaterThanOrEqual(2800);
  await expect(page.getByText(freshName)).toBeVisible();
  await expect(page.getByText(oldName)).toHaveCount(0);
  await pendingDone;
  expect(swFetchCount).toBe(1);

  // 2. Navigating to another slug in the same SPA before a late response arrives never overwrites it
  await replaceMenuCocktails(request, menu.id, [oldCocktail.id]);
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(freshName)).toBeVisible();
  await page.getByRole('banner').getByRole('link').first().click();
  await page.getByRole('link', { name: otherMenuName }).click();
  await expect(page.getByText(otherCocktailName)).toBeVisible();
  await pendingDone;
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
  expect(swFetchCount).toBe(2);

  // 3. A late transient 503 keeps the 3 s fallback visible and leaves the 200 cache intact
  failStatus = 503;
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  await pendingDone;
  // Give the SW time to run cacheWillUpdate (rejecting 503) and ensure the fallback remains intact
  await page.waitForTimeout(200);
  await expect(page.getByText(oldName)).toBeVisible();
  await waitForCachedStatus(menuData, 200);
  expect(swFetchCount).toBe(3);

  // 4. An older 200 finishing out of order after a newer 404 in a second tab updates BOTH tabs and never revives the cache
  failStatus = null;
  holdNextResponse = true;
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  await api.setMenuPublished(menu.id, false);
  delayMs = 0;
  const secondTab = await context.newPage();
  await secondTab.goto(`/menu/${menu.slug}`);
  await expect(secondTab.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  // First tab (which was showing the 3 s fallback) must also switch to Not Found immediately
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  await expect(page.getByText(oldName)).toHaveCount(0);
  await waitForCachedStatus(menuData, 404);
  releaseHeld();
  await heldDone;
  // Wait for the SW to finish processing the released older 200, then verify offline reload stays 404
  await page.waitForTimeout(200);
  await waitForCachedStatus(menuData, 404);
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  await expect(secondTab.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  expect(swFetchCount).toBe(5);
  await context.unroute(`**${menuData}`, routeHandler);
  await context.setOffline(true);
  await secondTab.reload();
  await expect(secondTab.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  await expect(secondTab.getByText(oldName)).toHaveCount(0);
  await secondTab.close();
  await context.setOffline(false);
  await context.route(`**${menuData}`, routeHandler);

  // 5. A late 404 after a cached 200 fallback replaces the view with Not Found; admin preview stays isolated
  await api.setMenuPublished(menu.id, true);
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  await waitForCachedStatus(menuData, 200);
  await api.setMenuPublished(menu.id, false);
  delayMs = 3500;
  const beforeStep5 = swFetchCount;
  await page.goto(`/menu/${menu.slug}`);
  await expect(page.getByText(oldName)).toBeVisible();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Menu not found');
  await expect(page.getByText(oldName)).toHaveCount(0);
  await pendingDone;
  await waitForCachedStatus(menuData, 404);
  expect(swFetchCount - beforeStep5).toBe(1);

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
  context,
  request,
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

  interface HeldRequest {
    started: Promise<void>;
    release: () => void;
    done: Promise<void>;
    markStarted: () => void;
    waitRelease: Promise<void>;
    markDone: () => void;
  }
  const pendingHolds: HeldRequest[] = [];
  let swFetchCount = 0;

  const queueHold = (): HeldRequest => {
    let markStarted = () => {};
    let release = () => {};
    let markDone = () => {};
    const entry: HeldRequest = {
      started: new Promise<void>((r) => {
        markStarted = r;
      }),
      release: () => {
        release();
      },
      done: new Promise<void>((r) => {
        markDone = r;
      }),
      markStarted,
      waitRelease: new Promise<void>((r) => {
        release = r;
      }),
      markDone,
    };
    pendingHolds.push(entry);
    return entry;
  };

  const routeHandler = async (route: Parameters<Parameters<typeof context.route>[1]>[0]) => {
    if (!route.request().serviceWorker()) {
      await route.fallback();
      return;
    }
    swFetchCount += 1;
    const hold = pendingHolds.shift();
    if (!hold) {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    hold.markStarted();
    await hold.waitRelease;
    await route.fulfill({ response });
    hold.markDone();
  };
  await context.route(`**${menuData}`, routeHandler);

  const waitNextUpdatedMessage = () =>
    page.evaluate(
      (targetPath) =>
        new Promise<{ seq?: string }>((resolve) => {
          const handler = (event: MessageEvent) => {
            if (event.data?.type === 'carta:public-updated' && event.data?.path === targetPath) {
              navigator.serviceWorker.removeEventListener('message', handler);
              resolve(event.data as { seq?: string });
            }
          };
          navigator.serviceWorker.addEventListener('message', handler);
        }),
      menuData,
    );

  const parseSwSeq = (raw: string | undefined): { epoch: string; seq: number } => {
    expect(raw, 'expected X-Carta-Sw-Seq header from service worker').toBeDefined();
    const sep = raw!.lastIndexOf(':');
    expect(sep).toBeGreaterThan(0);
    return { epoch: raw!.slice(0, sep), seq: Number(raw!.slice(sep + 1)) };
  };

  // Case 1: Request 1 falls back at 3 s -> open recipe -> return (Request 2 in flight, direct 404)
  // Request 1's older 200 arrives during Request 2, then Request 2's direct 404 finishes: 404 must win.
  const req1a = queueHold();
  const res1aPromise = page.waitForResponse((res) => new URL(res.url()).pathname === menuData);
  const startedA = Date.now();
  await page.goto(`/menu/${menu.slug}`);
  const res1a = await res1aPromise;
  expect(res1a.headers()['x-carta-sw-fallback']).toBe('1');
  await expect(page.getByText(oldName)).toBeVisible();
  expect(Date.now() - startedA).toBeGreaterThanOrEqual(2800);
  await req1a.started;

  await page.getByRole('link', { name: oldName }).click();
  await expect(page.getByRole('heading', { level: 1, name: oldName })).toBeVisible();
  await api.setMenuPublished(menu.id, false);

  const req2a = queueHold();
  const updated1a = waitNextUpdatedMessage();
  const res2aPromise = page.waitForResponse((res) => new URL(res.url()).pathname === menuData);
  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  await req2a.started;

  // Release older 200 from Request 1 while Request 2 (404) is still in flight
  req1a.release();
  await req1a.done;
  const upd1a = await updated1a;

  // Now release Request 2's direct 404: verify the page received a direct SW 404 with a newer seq
  req2a.release();
  await req2a.done;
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

  const req1b = queueHold();
  const res1bPromise = page.waitForResponse((res) => new URL(res.url()).pathname === menuData);
  const startedB = Date.now();
  await page.goto(`/menu/${menu.slug}`);
  const res1b = await res1bPromise;
  expect(res1b.headers()['x-carta-sw-fallback']).toBe('1');
  await expect(page.getByText(oldName)).toBeVisible();
  expect(Date.now() - startedB).toBeGreaterThanOrEqual(2800);
  await req1b.started;

  await page.getByRole('link', { name: oldName }).click();
  await expect(page.getByRole('heading', { level: 1, name: oldName })).toBeVisible();
  await replaceMenuCocktails(request, menu.id, [freshCocktail.id]);

  const req2b = queueHold();
  const updated1b = waitNextUpdatedMessage();
  const res2bPromise = page.waitForResponse((res) => new URL(res.url()).pathname === menuData);
  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  await req2b.started;

  req1b.release();
  await req1b.done;
  const upd1b = await updated1b;

  req2b.release();
  await req2b.done;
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
  const countAfterDirect200 = swFetchCount;
  await page.getByRole('link', { name: freshName }).click();
  await expect(page.getByRole('heading', { level: 1, name: freshName })).toBeVisible();
  await page.getByRole('link', { name: `Back to menu, ${menuName}` }).click();
  await expect(page.getByText(freshName)).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(250);
  expect(swFetchCount).toBe(countAfterDirect200);
});
