import { describe, it, expect, vi } from 'vitest';
import os from 'os';
import path from 'path';
import { config, resolveUploadDir } from '../config';
import { isDirectChild, isSuiteUploadDir, removeSuiteUploadDir } from './uploadDir';

describe('upload folder check', () => {
  const tmp = path.join(path.sep, 'scratch', 'tmp');
  const child = path.join(tmp, 'carta-uploads-abc');

  it.each([
    ['a plain temporary folder', tmp],
    ['a redundant separator in the temporary folder', tmp.replace('tmp', `${path.sep}tmp`)],
    ['a trailing separator', `${tmp}${path.sep}`],
  ])('should accept a direct child of %s', (_form, parent) => {
    expect(isDirectChild(parent, child)).toBe(true);
  });

  it.each([
    [
      'a folder under a sibling with the same prefix',
      path.join(`${tmp}-other`, 'carta-uploads-abc'),
    ],
    ['a sibling with the same prefix', `${tmp}-other`],
    ['the temporary folder itself', tmp],
    ['a folder that climbs out', `${tmp}${path.sep}..${path.sep}uploads`],
  ])('should not take %s for a direct child', (_case, directory) => {
    expect(isDirectChild(tmp, directory)).toBe(false);
  });

  it('should clear the folder of this test file', () => {
    const remove = vi.fn();

    removeSuiteUploadDir(config.uploadDir, remove);

    expect(remove).toHaveBeenCalledWith(config.uploadDir, { recursive: true, force: true });
  });

  it.each([
    ['another child of the temporary folder', path.join(os.tmpdir(), 'carta-uploads-other')],
    [
      'a sibling of the temporary folder with the same prefix',
      path.join(`${path.resolve(os.tmpdir())}-other`, 'carta-uploads-other'),
    ],
    ['the repository uploads folder', resolveUploadDir({})],
  ])('should not clear %s', (_case, directory) => {
    const remove = vi.fn();

    expect(() => removeSuiteUploadDir(directory, remove)).toThrow('Refusing to clear');
    expect(remove).not.toHaveBeenCalled();
  });

  it('should not clear anything when the reference folder of the suite is missing', () => {
    const reference = process.env.CARTA_TEST_UPLOAD_DIR;
    const remove = vi.fn();

    vi.stubEnv('CARTA_TEST_UPLOAD_DIR', undefined);
    try {
      expect(process.env.CARTA_TEST_UPLOAD_DIR).toBeUndefined();
      expect(() => removeSuiteUploadDir(config.uploadDir, remove)).toThrow('Refusing to clear');
      expect(remove).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }

    expect(process.env.CARTA_TEST_UPLOAD_DIR).toBe(reference);
    expect(isSuiteUploadDir(config.uploadDir)).toBe(true);
  });

  it('should refuse the folder of this test file under another parent', () => {
    expect(isSuiteUploadDir(config.uploadDir, path.join(os.tmpdir(), 'elsewhere'))).toBe(false);
  });

  it('should refuse the repository uploads folder even as a child of the given parent', () => {
    const uploads = resolveUploadDir({});

    expect(isSuiteUploadDir(uploads, path.dirname(uploads))).toBe(false);
  });
});
