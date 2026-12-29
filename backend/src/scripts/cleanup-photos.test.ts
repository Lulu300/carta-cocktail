import { spawnSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { config } from '../config';
import {
  cleanDatabase,
  seedCocktail,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from '../test/helpers';
import { testImage, uploadedFile, writeStoredPhoto } from '../test/images';
import { removeSuiteUploadDir } from '../test/uploadDir';
import { derivedVariantNames, storeUploadedImage } from '../services/cocktail/imageVariants';
import { MAX_IMAGE_BYTES } from '../services/cocktail/cocktailImage';
import { previewCleanup, removeSelectedPhotos } from '../services/orphanPhotos';
import { runCleanup } from './cleanup-photos';
import { TEST_DATABASE_PATH } from '../test/testDatabase';

beforeAll(setupTestDatabase);
afterAll(teardownTestDatabase);
beforeEach(async () => {
  await cleanDatabase();
  await seedRequiredData();
  removeSuiteUploadDir(config.uploadDir);
  fs.mkdirSync(config.uploadDir);
  vi.stubEnv('LANG', 'en');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const files = () => fs.readdirSync(config.uploadDir).sort();
const confirm = (...keys: string[]) => runCleanup(['--delete', ...keys, '--confirm-offline']);
const upload = async () => storeUploadedImage(await testImage());

it('keeps even a confirmed orphan when a restore needs recovery', async () => {
  await upload();
  const { selection } = (await previewCleanup()).candidates[0];
  const before = files();
  const marker = TEST_DATABASE_PATH + '.restore-pending';
  fs.mkdirSync(marker);
  try {
    expect(await confirm(selection)).toBe(2);
    expect(files()).toEqual(before);
  } finally {
    fs.rmdirSync(marker);
  }
});

it('previews in a separate process and removes only the named file on explicit confirmation', async () => {
  const orphan = await upload();
  const before = files();
  const script = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'src/scripts/cleanup-photos.ts', ...args], {
      encoding: 'utf8',
    });
  const result = script();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain(
    'Candidates 4 Bytes ' +
      before.reduce((total, file) => total + fs.statSync(uploadedFile(file)).size, 0),
  );
  const key = result.stdout.match(/Original \d+ (\S+)/)?.[1];
  expect(key).toContain(orphan + '@');
  expect(files()).toEqual(before);
  const applied = script('--delete', key!, '--confirm-offline');
  expect(applied.status, applied.stderr).toBe(0);
  expect(applied.stdout).toContain('Removed 1 / 1 ' + orphan);
  expect(files()).toEqual(derivedVariantNames(orphan).sort());
  expect(await confirm(key!)).toBe(1);
  expect((await previewCleanup()).candidates).toHaveLength(3);
});

it('keeps active, legacy and missing originals and their copies separate from unrecognized entries', async () => {
  const active = await upload();
  const orphan = await upload();
  const legacy = active.replace('.webp', '.jpg');
  await seedCocktail({ imagePath: legacy });
  const missing = await upload();
  fs.unlinkSync(uploadedFile(missing));
  await seedCocktail({ imagePath: missing });
  await seedCocktail({ imagePath: active });
  const linked = `${crypto.randomUUID()}.webp`;
  fs.symlinkSync(uploadedFile(active), uploadedFile(linked));
  await writeStoredPhoto('manual.webp', await testImage({ format: 'webp' }));
  for (const dir of ['.restore-test', '.pre-restore-test', 'nested']) {
    fs.mkdirSync(uploadedFile(dir));
    fs.copyFileSync(uploadedFile(active), uploadedFile(dir + '/' + active));
  }
  const before = files();
  const preview = await previewCleanup();
  expect(preview.unknown).toBe(5);
  expect(preview.missingPhotos).toBe(2);
  expect(preview.candidates.map((file) => file.name).sort()).toEqual(
    [orphan, ...derivedVariantNames(orphan)].sort(),
  );
  vi.stubEnv('LANG', 'fr_FR.UTF-8');
  expect(await runCleanup([])).toBe(0);
  expect(console.log).toHaveBeenCalledWith('Candidats', 4, 'Octets', expect.any(Number));
  expect(await confirm(...preview.candidates.map((file) => file.selection))).toBe(0);
  expect(files()).toEqual(before.filter((name) => !name.startsWith(orphan.slice(0, 36))));
  expect(fs.lstatSync(uploadedFile(linked)).isSymbolicLink()).toBe(true);
  expect(await previewCleanup()).toMatchObject({ candidates: [] });
});

it('does not trust an upload name, a decodable image alone or multiple links to the same file', async () => {
  const write = (content: Buffer) => writeStoredPhoto(`${crypto.randomUUID()}.webp`, content);
  await write(Buffer.from('manual notes'));
  await write(await testImage());
  await write(await testImage({ format: 'webp', width: 1601 }));
  await write(await testImage({ format: 'webp', withGps: true }));
  await write(Buffer.alloc(MAX_IMAGE_BYTES + 1));
  const main = await upload();
  fs.linkSync(uploadedFile(main), uploadedFile('second-name.webp'));
  const [copy] = derivedVariantNames(main);
  await seedCocktail({ imagePath: copy });
  const before = files();
  const preview = await previewCleanup();
  expect(preview.unknown).toBe(7);
  expect(preview.candidates.map((file) => file.name).sort()).toEqual(
    derivedVariantNames(main).slice(1).sort(),
  );
  expect(files()).toEqual(before);
});

it('rejects missing confirmation, missing selection, arbitrary paths and mixed or repeated selections', async () => {
  const name = await upload();
  const before = files();
  const { selection } = (await previewCleanup()).candidates[0];
  expect(await runCleanup(['--delete', selection])).toBe(2);
  expect(await runCleanup(['--delete', '--confirm-offline'])).toBe(2);
  expect(await runCleanup(['--all', selection, '--confirm-offline'])).toBe(2);
  expect(await confirm(selection, '../' + name)).toBe(1);
  expect(await confirm(selection, selection)).toBe(1);
  expect(await confirm(name)).toBe(1);
  expect(files()).toEqual(before);
});

it.each(['original', 'legacy', 'case', 'direct'] as const)(
  'rechecks a new %s reference even after the confirmation scan',
  async (kind) => {
    const name = await upload();
    const preview = await previewCleanup();
    const copy = preview.candidates.find((file) => file.name !== name)!;
    const paths = {
      original: name,
      legacy: name.replace('.webp', '.png'),
      case: name.toUpperCase(),
      direct: copy.name,
    };
    await seedCocktail({ imagePath: paths[kind] });
    expect(await removeSelectedPhotos(preview, [copy.selection], [])).toBe(false);
    expect(files()).toHaveLength(4);
  },
);

it.each(['rewrite', 'replace', 'link', 'lost'])(
  'refuses a stale selection after a %s',
  async (change) => {
    const name = await upload();
    const preview = await previewCleanup();
    const file = uploadedFile(name);
    const key = preview.candidates.find((item) => item.name === name)!.selection;
    const bytes = fs.readFileSync(file);
    if (change === 'rewrite') fs.writeFileSync(file, Buffer.alloc(bytes.length));
    else fs.unlinkSync(file);
    if (change === 'replace') fs.writeFileSync(file, bytes);
    if (change === 'link') fs.symlinkSync(uploadedFile(derivedVariantNames(name)[0]), file);
    const before = files();
    expect(await removeSelectedPhotos(preview, [key], [])).toBe(false);
    expect(await confirm(key)).toBe(1);
    expect(files()).toEqual(before);
  },
);

it('stops on an unlink failure and reports precisely what was removed', async () => {
  await upload();
  const [first, second, third] = (await previewCleanup()).candidates;
  const unlink = fs.unlinkSync;
  vi.spyOn(fs, 'unlinkSync').mockImplementation((file) => {
    if (file === uploadedFile(second.name)) throw new Error('denied');
    unlink(file);
  });
  expect(await confirm(first.selection, second.selection, third.selection)).toBe(2);
  expect(console.log).toHaveBeenCalledWith('Removed', 1, '/', 3, first.name);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Partial removal'));
  expect(files()).not.toContain(first.name);
  expect(files()).toEqual(expect.arrayContaining([second.name, third.name]));
});

it('fails closed on an unreadable directory, an unsafe reference or a missing database', async () => {
  const name = await upload();
  const { selection } = (await previewCleanup()).candidates[0];
  const read = vi.spyOn(fs, 'readdirSync').mockImplementationOnce(() => {
    throw new Error('denied');
  });
  expect(await confirm(selection)).toBe(2);
  read.mockRestore();
  await seedCocktail({ imagePath: '../' + name });
  expect(await confirm(selection)).toBe(2);
  vi.stubEnv('DATABASE_URL', 'file:' + uploadedFile('absent.db'));
  expect(await confirm(selection)).toBe(2);
  expect(files()).toHaveLength(4);
});

it('refuses a linked photo in use, even when its target would otherwise be selectable', async () => {
  const name = await upload();
  const { selection } = (await previewCleanup()).candidates.find((file) => file.name === name)!;
  await seedCocktail({ imagePath: 'linked.webp' });
  fs.symlinkSync(name, uploadedFile('linked.webp'));
  expect(await confirm(selection)).toBe(2);
  expect(files()).toContain(name);
});

it.each(['.restore-work', '.pre-restore-work', 'link'])(
  'rejects %s as the upload root',
  async (folder) => {
    const name = await upload();
    const root = uploadedFile(folder);
    if (folder === 'link') fs.symlinkSync(config.uploadDir, root);
    else fs.mkdirSync(root);
    const once = config.uploadDir;
    try {
      config.uploadDir = root;
      expect(await runCleanup([])).toBe(2);
    } finally {
      config.uploadDir = once;
    }
    expect(files()).toContain(name);
  },
);

it.each(['#old.jpg', '?v=1.jpg', '%23old.jpg', ' 1x,other.jpg', '\tother.jpg', '\nold.jpg'])(
  'refuses a URL-ambiguous reference ending in %j before cleanup',
  async (suffix) => {
    const name = await upload();
    const { selection } = (await previewCleanup()).candidates.find((file) => file.name === name)!;
    const imagePath = name + suffix;
    await writeStoredPhoto(imagePath, await testImage());
    await seedCocktail({ imagePath });
    const before = files();
    expect(await confirm(selection)).toBe(2);
    expect(files()).toEqual(before);
  },
);

it.each(['.webp#old.jpg', '.webp?v=1.jpg', '%2Ewebp'])(
  'stops when a reference ending in %s appears after the final preview',
  async (suffix) => {
    const name = await upload();
    const preview = await previewCleanup();
    const selected = preview.candidates.find((file) => file.name === name)!;
    await seedCocktail({ imagePath: name.replace('.webp', suffix) });
    const removed: string[] = [];
    await expect(removeSelectedPhotos(preview, [selected.selection], removed)).rejects.toThrow(
      'Cannot verify photo references',
    );
    expect(removed).toEqual([]);
    expect(files()).toContain(name);
  },
);
