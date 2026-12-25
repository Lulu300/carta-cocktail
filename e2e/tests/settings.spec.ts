import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, adminToken, uniqueName } from '../support/api';
import { expectAccessible } from '../support/a11y';
import { expectFitsScreen } from '../support/layout';

test.use({ storageState: ADMIN_STATE_FILE, viewport: { width: 375, height: 812 } });

test('site settings require a successful read before a list can be replaced', async ({
  page,
  request,
}) => {
  const path = '/api/settings';
  const headers = { Authorization: `Bearer ${adminToken()}` };
  const initial = await request.get(path, { headers });
  expect(initial.ok()).toBe(true);
  const { siteName, siteIcon, embedOrigins, codeModeEnabled } = await initial.json();
  const sites = ['https://one.example', 'https://two.example'];
  const name = uniqueName('Demo');
  const setup = await request.put(path, {
    headers,
    data: { siteName: name, siteIcon: '🍋', embedOrigins: sites },
  });
  expect(setup.ok()).toBe(true);

  try {
    const writes: string[] = [];
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (req.method() === 'PUT' && url.pathname.startsWith(path)) writes.push(url.pathname);
    });
    // Drop only the initial read. The retry and the save go through nginx to the real API.
    await page.route('**/api/settings', (route) => route.abort('failed'), { times: 1 });
    await page.goto('/admin/settings');
    const alert = page.getByRole('alert').filter({ hasText: 'An error occurred' });
    await expect(alert).toBeVisible();
    const origins = page.getByRole('textbox', { name: 'Allowed sites' });
    const site = page.getByRole('textbox', { name: 'Site Name' });
    const icons = page.getByRole('group', { name: 'Site Icon' });
    const mode = page.getByRole('switch', { name: 'Code Mode' });
    for (const control of [site, icons, origins, mode]) await expect(control).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Email Address' })).toBeEditable();
    await expect(page.getByRole('button', { name: 'Export Backup' })).toBeEnabled();
    await expect(page.locator('input[type="file"][accept=".zip"]')).toHaveCSS('display', 'none');
    await expectFitsScreen(page);
    await expectAccessible(page);

    await alert.getByRole('button', { name: 'Retry' }).click();
    await expect(site).toHaveValue(name);
    await expect(icons.getByRole('button', { name: '🍋' })).toHaveAttribute('aria-pressed', 'true');
    await expect(mode).toBeChecked({ checked: codeModeEnabled });
    await expect(origins).toHaveValue(sites.join('\n'));
    await expect(alert).toHaveCount(0);
    await expectFitsScreen(page);
    expect(writes).toEqual([]);

    const updated = [...sites, 'https://three.example'];
    await origins.fill(`${await origins.inputValue()}\nhttps://three.example`);
    const saved = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === path && response.request().method() === 'PUT',
    );
    await page
      .locator('form')
      .filter({ has: origins })
      .getByRole('button', { name: 'Save' })
      .click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).toEqual({ embedOrigins: updated });
    expect(await response.json()).toMatchObject({ embedOrigins: updated, siteIcon: '🍋' });
    await expect(page.getByText('Allowed sites updated')).toBeVisible();
    expect(writes).toEqual([path]);
  } finally {
    const restored = await request.put(path, {
      headers,
      data: { siteName, siteIcon, embedOrigins },
    });
    expect(restored.ok()).toBe(true);
  }
});
