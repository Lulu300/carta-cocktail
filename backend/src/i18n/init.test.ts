import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import i18next, { type Callback, type InitOptions } from 'i18next';

/** Runs src/i18n/index.ts again: i18next itself stays the same shared instance. */
function loadI18nModule() {
  vi.resetModules();
  return import('.');
}

beforeEach(() => {
  // The shared instance is already initialized by the first load: only the calls matter here
  vi.spyOn(i18next, 'use').mockReturnValue(i18next);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('i18next contract', () => {
  it('resolves init() even when loading fails, with the error for the callback only', async () => {
    const loadError = new Error('simulated load failure');
    const onInit = vi.fn();
    const instance = i18next.createInstance();
    instance.use({
      type: 'backend',
      init: () => {},
      read: (_language: string, _namespace: string, done: (error: Error, data: false) => void) =>
        done(loadError, false),
    });

    await expect(instance.init({ lng: 'en', fallbackLng: 'en' }, onInit)).resolves.toBeDefined();

    expect(onInit).toHaveBeenCalledWith([loadError], expect.any(Function));
  });
});

describe('i18nReady', () => {
  it('fails the import when i18next reports an error to the callback', async () => {
    vi.spyOn(i18next, 'init').mockImplementation(((_options: InitOptions, callback: Callback) => {
      callback(new Error('simulated i18n failure'), i18next.t);
      return Promise.resolve(i18next.t);
    }) as typeof i18next.init);

    await expect(loadI18nModule()).rejects.toThrow('simulated i18n failure');
  });

  it('passes on a rejection of init()', async () => {
    vi.spyOn(i18next, 'init').mockImplementation(() => Promise.reject(new Error('simulated')));

    // Read in the same step as the import, as src/index.ts does: nothing is left unhandled
    const { i18nReady } = await loadI18nModule();
    await expect(i18nReady).rejects.toThrow('simulated');
  });
});
