import { readFile } from 'node:fs/promises';
import { expect, test } from '../support/test';
import { ADMIN_STATE_FILE, AdminApi, adminToken, signInAsAdmin, uniqueName } from '../support/api';
import { PHOTO_PNG } from '../support/photo';

test.use({ storageState: ADMIN_STATE_FILE });

test('a restore brings back the original photo and removes changes made after export', async ({
  page,
  request,
}) => {
  const api = new AdminApi(request);
  const cocktailName = uniqueName('Backed up');
  const { id } = await api.createCocktail(cocktailName);
  const cocktailUrl = `/api/cocktails/${id}`;
  const session = { Authorization: `Bearer ${adminToken()}` };

  async function uploadPhoto() {
    const response = await request.post(`${cocktailUrl}/image`, {
      headers: session,
      multipart: { image: { name: 'photo.png', mimeType: 'image/png', buffer: PHOTO_PNG } },
    });
    expect(response.ok()).toBe(true);
    return ((await response.json()) as { imagePath: string }).imagePath;
  }

  const imagePath = await uploadPhoto();
  const photoUrl = `/uploads/${imagePath}`;
  const photo = await request.get(photoUrl);
  expect(photo.headers()['content-type']).toBe('image/webp');
  const original = await photo.body();
  expect(original.length).toBeGreaterThan(0);

  await page.goto('/admin/settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Backup' }).click();
  const archivePath = test.info().outputPath('backup.zip');
  await (await download).saveAs(archivePath);
  // A ZIP archive starts with "PK"
  expect((await readFile(archivePath)).subarray(0, 2).toString()).toBe('PK');

  const laterName = uniqueName('Created after export');
  await api.createCocktail(laterName);
  expect(await api.listCocktailNames()).toEqual(expect.arrayContaining([cocktailName, laterName]));
  // Replacing a photo deletes its old file, so a no-op restore cannot pass the photo check.
  const replacement = await uploadPhoto();
  expect(replacement).not.toBe(imagePath);
  expect((await request.get(photoUrl)).status()).toBe(404);

  // The file input is hidden behind the "Select ZIP file" button
  await page.locator('input[type="file"][accept=".zip"]').setInputFiles(archivePath);
  await page.getByRole('button', { name: 'Restore Backup' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore Backup' }).click();

  // A restore ends every session: the admin has to sign in again
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText(/Backup restored/)).toBeVisible();
  expect((await request.get(cocktailUrl, { headers: session })).status()).toBe(401);

  // The journeys after this one need a session: the restored database holds the same admin
  await signInAsAdmin(request);
  const restoredNames = await api.listCocktailNames();
  expect(restoredNames).toContain(cocktailName);
  expect(restoredNames).not.toContain(laterName);
  const restored = await request.get(cocktailUrl, {
    headers: { Authorization: `Bearer ${adminToken()}` },
  });
  expect(await restored.json()).toMatchObject({ name: cocktailName, imagePath });
  expect(await (await request.get(photoUrl)).body()).toEqual(original);
  expect((await request.get(`/uploads/${replacement}`)).status()).toBe(404);
});
