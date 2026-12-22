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

// What the installed i18next does, on separate instances
describe('i18next contract', () => {
  it('is ready when init() returns with bundled messages', async () => {
    const instance = i18next.createInstance();

    const resources = { en: { translation: { hello: 'Hello' } } };
    const initialized = instance.init({ lng: 'en', resources });

    expect(instance.isInitialized).toBe(true);
    expect(instance.t('hello')).toBe('Hello');
    await initialized;
  });

  it('throws from init() itself when a synchronous step fails', () => {
    const instance = i18next.createInstance();
    instance.use({
      type: 'languageDetector',
      init: () => {},
      detect: () => {
        throw new Error('simulated detector failure');
      },
      cacheUserLanguage: () => {},
    });

    expect(() => instance.init({ resources: {} })).toThrow('simulated detector failure');
  });

  it('resolves init() even when a backend fails, with the error for the callback only', async () => {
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

// How src/i18n/index.ts handles each outcome of a simulated init()
describe('i18nReady', () => {
  it('fails the import when i18next reports an error to the callback', async () => {
    vi.spyOn(i18next, 'init').mockImplementation(((_options: InitOptions, callback: Callback) => {
      callback(new Error('simulated i18n failure'), i18next.t);
      return Promise.resolve(i18next.t);
    }) as typeof i18next.init);

    await expect(loadI18nModule()).rejects.toThrow('simulated i18n failure');
  });

  it('passes on a rejection of init(), which the installed i18next never produces', async () => {
    vi.spyOn(i18next, 'init').mockImplementation(() => Promise.reject(new Error('simulated')));

    // Read in the same step as the import, as src/index.ts does: nothing is left unhandled
    const { i18nReady } = await loadI18nModule();
    await expect(i18nReady).rejects.toThrow('simulated');
  });
});
