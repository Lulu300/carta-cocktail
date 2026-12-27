import { describe, it, expect, vi, afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { config } from '../../config';
import { gate } from '../../test/gate';
import {
  cleanDatabase,
  seedCocktail,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from '../../test/helpers';
import { uploadedFile } from '../../test/images';
import { removeSuiteUploadDir } from '../../test/uploadDir';
import { foldSpelling, volumeFolds } from '../../test/volume';
import { removeImageFile } from './cocktailImage';
import { safeUploadPath } from './imageVariants';

beforeAll(setupTestDatabase);
beforeEach(async () => {
  await cleanDatabase();
  await seedRequiredData();
  removeSuiteUploadDir(config.uploadDir);
  fs.mkdirSync(config.uploadDir);
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(teardownTestDatabase);

describe('safeUploadPath', () => {
  it('should keep a plain file name in the upload folder', () => {
    expect(safeUploadPath('photo.png')).toBe(path.join(config.uploadDir, 'photo.png'));
  });

  it.each(['../../etc/passwd', '/etc/passwd', '../photo.png', 'sub/photo.png', 'photo.png/'])(
    'should refuse %s, which is not a bare file name',
    (imagePath) => {
      expect(safeUploadPath(imagePath)).toBeNull();
    },
  );

  it.each(['', '.', '..', '/'])(
    'should refuse %j, which names a folder, not a file',
    (imagePath) => {
      expect(safeUploadPath(imagePath)).toBeNull();
    },
  );
});

describe('removeImageFile', () => {
  it('should delete the file from the upload folder', async () => {
    const file = path.join(config.uploadDir, 'to-remove.png');
    fs.mkdirSync(config.uploadDir, { recursive: true });
    fs.writeFileSync(file, 'png');

    await removeImageFile('to-remove.png');

    expect(fs.existsSync(file)).toBe(false);
  });

  it('should delete the smaller copies with the photo', async () => {
    fs.mkdirSync(config.uploadDir, { recursive: true });
    const files = ['photo.jpg', 'photo-960.webp', 'photo-480.webp', 'photo-og.jpg'];
    for (const name of [...files, 'photo-other.webp']) {
      fs.writeFileSync(path.join(config.uploadDir, name), 'image');
    }

    await removeImageFile('photo.jpg');

    for (const name of files) expect(fs.existsSync(path.join(config.uploadDir, name))).toBe(false);
    expect(fs.existsSync(path.join(config.uploadDir, 'photo-other.webp'))).toBe(true);
  });

  it('should ignore a file that is already gone', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(removeImageFile('never-existed.png')).resolves.toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(['..', '.', '/', '../to-keep.png'])('should do nothing for %j', async (imagePath) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unlink = vi.spyOn(fs.promises, 'unlink');

    await removeImageFile(imagePath);

    expect(unlink).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('should delete no copy of a name that is a folder', async () => {
    fs.writeFileSync(uploadedFile('..-480.webp'), 'image');

    await removeImageFile('..');

    expect(fs.readdirSync(config.uploadDir)).toEqual(['..-480.webp']);
  });

  it('should log, not throw, when the file cannot be deleted', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // A folder cannot be unlinked
    fs.mkdirSync(path.join(config.uploadDir, 'a-folder'), { recursive: true });

    await expect(removeImageFile('a-folder')).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledOnce();
    expect(fs.existsSync(path.join(config.uploadDir, 'a-folder'))).toBe(true);
  });

  it('should keep the copies of a photo another recipe still names, even if the photo is lost', async () => {
    await seedCocktail({ imagePath: 'photo.jpg' });
    fs.writeFileSync(uploadedFile('photo-480.webp'), 'last image');

    await removeImageFile('photo.jpg');

    expect(fs.readdirSync(config.uploadDir)).toEqual(['photo-480.webp']);
  });

  it.each(['photo-960.webp', 'photo-480.webp', 'photo-og.jpg'])(
    'should keep the exact reference %s even if the reported identities differ',
    async (name) => {
      await seedCocktail({ imagePath: name });
      fs.writeFileSync(uploadedFile('photo.jpg'), 'old');
      fs.writeFileSync(uploadedFile(name), 'kept');
      const stat = fs.promises.stat;
      let lookups = 0;
      vi.spyOn(fs.promises, 'stat').mockImplementation((async (
        ...args: Parameters<typeof stat>
      ) => {
        const info = await stat(...args);
        if (args[0] === uploadedFile(name) && ++lookups === 2) return { ...info, ino: -1n };
        return info;
      }) as typeof stat);

      await removeImageFile('photo.jpg');

      expect(lookups).toBe(2);
      expect(fs.readdirSync(config.uploadDir)).toEqual([name]);
      expect(fs.readFileSync(uploadedFile(name), 'utf8')).toBe('kept');
    },
  );

  it('should keep a photo and its copies for a recipe that spells its name otherwise', async () => {
    foldSpelling('OLD.JPG', 'old.jpg');
    await seedCocktail({ imagePath: 'OLD.JPG' });
    for (const name of ['old.jpg', 'old-480.webp']) fs.writeFileSync(uploadedFile(name), name);

    await removeImageFile('old.jpg');

    expect(fs.readdirSync(config.uploadDir).sort()).toEqual(['old-480.webp', 'old.jpg']);
  });

  it('should delete the copies left by a lost photo beside another lost photo', async () => {
    await seedCocktail({ imagePath: 'other.jpg' });
    fs.writeFileSync(uploadedFile('photo-480.webp'), 'copy');

    await removeImageFile('photo.jpg');

    expect(fs.readdirSync(config.uploadDir)).toEqual([]);
  });

  it('should keep the file a referenced link leads to', async () => {
    await seedCocktail({ imagePath: 'link.jpg' });
    fs.writeFileSync(uploadedFile('photo.jpg'), 'image');
    fs.symlinkSync('photo.jpg', uploadedFile('link.jpg'));

    await removeImageFile('photo.jpg');

    expect(fs.readFileSync(uploadedFile('link.jpg'), 'utf8')).toBe('image');
  });

  it('should keep and report an original sharing a hard link with another recipe', async () => {
    await seedCocktail({ imagePath: 'old.jpg' });
    fs.writeFileSync(uploadedFile('old.jpg'), 'shared');
    fs.linkSync(uploadedFile('old.jpg'), uploadedFile('OLD-480.WEBP'));
    fs.writeFileSync(uploadedFile('OLD-480-og.jpg'), 'preview');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await removeImageFile('OLD-480.WEBP');

    expect(fs.readdirSync(config.uploadDir).sort()).toEqual([
      'OLD-480-og.jpg',
      'OLD-480.WEBP',
      'old.jpg',
    ]);
    expect(fs.readFileSync(uploadedFile('old.jpg'), 'utf8')).toBe('shared');
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/Kept .*hard link/i));
  });

  it.each([
    ['old.jpg', 'old-480.webp', 'OLD-480.WEBP'],
    ['café.jpg', 'café-480.webp', 'cafe\u0301-480.webp'],
  ])(
    'should keep a newly published copy of %s under a referenced alias',
    async (source, copy, alias) => {
      const folds = volumeFolds(copy, alias);
      await seedCocktail({ imagePath: alias });
      fs.writeFileSync(uploadedFile(source), 'source');
      const pause = gate();
      const stat = fs.promises.stat;
      let first = true;
      vi.spyOn(fs.promises, 'stat').mockImplementation((async (
        ...args: Parameters<typeof stat>
      ) => {
        if (!first || ![uploadedFile(alias), uploadedFile(copy)].includes(String(args[0])))
          return stat(...args);
        first = false;
        try {
          return await stat(...args);
        } finally {
          await pause.wait();
        }
      }) as typeof stat);
      const running = removeImageFile(source);
      try {
        await Promise.race([
          pause.held,
          running.then(() => {
            throw new Error('Lookup skipped');
          }),
        ]);
        fs.writeFileSync(uploadedFile(copy), 'just published');
      } finally {
        pause.release();
        await running;
      }

      expect(fs.existsSync(uploadedFile(source))).toBe(false);
      expect(fs.readFileSync(uploadedFile(copy), 'utf8')).toBe('just published');
      expect(fs.existsSync(uploadedFile(alias))).toBe(folds);
    },
  );

  it('should tell apart two files whose large numbers are equal once rounded', async () => {
    await seedCocktail({ imagePath: 'other.jpg' });
    for (const name of ['photo.jpg', 'other.jpg']) fs.writeFileSync(uploadedFile(name), name);
    const base = 2n ** 60n;
    vi.spyOn(fs.promises, 'stat').mockImplementation((async (file: string) => {
      if (!fs.existsSync(file)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      return { dev: 1n, ino: file.endsWith('other.jpg') ? base : base + 1n };
    }) as unknown as typeof fs.promises.stat);

    await removeImageFile('photo.jpg');

    expect(fs.readdirSync(config.uploadDir)).toEqual(['other.jpg']);
  });

  it('should never look outside the upload folder for a name of the database', async () => {
    await seedCocktail({ imagePath: '../outside.jpg' });
    fs.writeFileSync(uploadedFile('photo.jpg'), 'image');
    const stat = vi.spyOn(fs.promises, 'stat');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await removeImageFile('photo.jpg');

    expect(fs.readdirSync(config.uploadDir)).toEqual(['photo.jpg']);
    expect(stat).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/ambiguous/i));
  });
});
