import '@testing-library/jest-dom/vitest';
import { File as NodeFile } from 'node:buffer';
import { afterEach, beforeAll, vi } from 'vitest';
import i18n from '../i18n';
import '../i18n/admin';
import { clearSessionToken } from '../services/sessionToken';
import { resetFactories } from './factories';
import { collectMissingKeys, takeMissingKeys } from './missingKeys';
import { resetCreatedIds } from './msw/handlers';
import { server } from './msw/server';

// Mock localStorage (Node.js 22+ built-in localStorage conflicts with jsdom)
const store: Record<string, string> = {};
const localStorageMock = {
  getItem: vi.fn((key: string) => store[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    store[key] = value;
  }),
  removeItem: vi.fn((key: string) => {
    delete store[key];
  }),
  clear: vi.fn(() => {
    Object.keys(store).forEach((k) => delete store[k]);
  }),
  get length() {
    return Object.keys(store).length;
  },
  key: vi.fn((index: number) => Object.keys(store)[index] ?? null),
};
Object.defineProperty(globalThis, 'localStorage', {
  get: () => localStorageMock,
  configurable: true,
});

// jsdom does not implement HTMLDialogElement.showModal/close: minimal polyfill
// that toggles `open` and emits `close`, enough for the Modal component.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
}

// Mock window.matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// Fake backend for every request of services/api.ts. A request with no handler
// fails the test, so a page cannot silently call an endpoint the test ignores.
// `onUnhandledFrame: 'error'` alone only logs and rejects the fetch, which a
// request nobody awaits (a reload after an invalidation) would hide: such
// requests are collected and turned into an error after the test.
const unhandledRequests: string[] = [];
server.events.on('request:unhandled', ({ request }) => {
  unhandledRequests.push(`${request.method} ${new URL(request.url).pathname}`);
});

// The real i18next instance, with the public and admin bundles as in the app once the admin is
// loaded: tests read the English messages. A key found in no bundle fails the test that displayed it.
collectMissingKeys();

// Node and DOM types disagree on the stream reader of a Blob.
type NodeFormData = FormData & { append(field: string, file: NodeFile): void };

// Vitest loses the name and bytes when constructing a Request from a jsdom File.
// Snapshot the form before waiting, then let Node serialize real files and set the boundary.
async function nodeFormData(form: FormData, signal?: AbortSignal | null) {
  signal?.throwIfAborted();
  const entries = Array.from(form);
  // The global FormData belongs to jsdom. An empty URL-encoded response gives us Node's.
  const body = (await new Response(new URLSearchParams()).formData()) as NodeFormData;
  for (const [field, value] of entries) {
    if (typeof value === 'string') {
      body.append(field, value);
    } else {
      signal?.throwIfAborted();
      const bytes = await value.arrayBuffer();
      const { name, type, lastModified } = value;
      body.append(field, new NodeFile([bytes], name, { type, lastModified }));
    }
  }
  signal?.throwIfAborted();
  return body;
}

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  const intercepted = globalThis.fetch;
  globalThis.fetch = (...args) => {
    const [input, init] = args;
    if (!(init?.body instanceof FormData)) return intercepted(...args);
    const options = { ...init };
    if (init.headers) options.headers = new Headers(init.headers);
    const signal = init.signal ?? (input instanceof Request ? input.signal : undefined);
    return nodeFormData(init.body, signal).then((body) => intercepted(input, { ...options, body }));
  };
  return () => {
    globalThis.fetch = intercepted;
    server.close();
  };
});

afterEach(async () => {
  // Back to English for the next test, only when this one changed it: each change also rewrites <html lang>.
  if (i18n.language !== 'en') await i18n.changeLanguage('en');
  server.resetHandlers();
  resetCreatedIds();
  resetFactories();
  // Start the next test with working, empty storage and no memory-only session.
  localStorageMock.getItem.mockReset();
  localStorageMock.setItem.mockReset();
  localStorageMock.removeItem.mockReset();
  localStorageMock.clear();
  clearSessionToken(null);
  localStorageMock.getItem.mockClear();
  localStorageMock.clear.mockClear();
  localStorageMock.key.mockClear();
  const absentKeys = takeMissingKeys();
  const unexpected = unhandledRequests.splice(0);
  if (absentKeys.length > 0) {
    throw new Error(`Translation keys found in no bundle: ${absentKeys.join(', ')}`);
  }
  if (unexpected.length > 0) {
    throw new Error(`Requests without a handler: ${unexpected.join(', ')}`);
  }
});
