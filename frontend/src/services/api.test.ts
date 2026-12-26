import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import i18n from '../i18n';
import { mockDownload } from '../test/download';
import {
  readForeignPreferences,
  readMissingExportSources,
  readUnknownReferences,
  readUnresolvedReferences,
  readUnsettledPreferences,
  readValidationIssues,
} from './importErrors';

// We test the request helper behavior by importing the module and mocking fetch
const mockFetch = vi.fn();

// What the backend answers on a 401 for a token that is present but invalid (backend/src/i18n/en.json, errors.invalidToken)
const INVALID_TOKEN_MESSAGE = 'Your session has expired or is no longer valid: sign in again';

beforeEach(() => {
  localStorage.clear();
  mockFetch.mockReset();
  // Set after the MSW server of src/test/setup.ts patched fetch: this unit test
  // checks the exact fetch calls, so it bypasses the fake backend.
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  const api = await getApi();
  api.setUnauthorizedHandler(null);
  // Some tests switch the UI language: restore the default for the next ones
  await i18n.changeLanguage('en');
});

// Dynamic import to get fresh module
async function getApi() {
  const mod = await import('./api');
  return mod;
}

function mockOk(data: unknown = {}) {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  });
}

/** A JSON response sent as an attachment, with or without a Content-Disposition header. */
function mockAttachment(data: unknown, disposition: string | null) {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
    headers: {
      get: (key: string) => (key.toLowerCase() === 'content-disposition' ? disposition : null),
    },
  });
}

function mockError(status: number, data: unknown) {
  mockFetch.mockResolvedValueOnce({
    ok: false,
    status,
    json: () => Promise.resolve(data),
  });
}

describe('API request helper', () => {
  it('should include auth header when token exists', async () => {
    localStorage.setItem('token', 'my-token');
    mockOk([]);
    const api = await getApi();
    await api.categories.list();
    const [, options] = mockFetch.mock.calls[0]!;
    expect(options.headers['Authorization']).toBe('Bearer my-token');
  });

  it('should set Content-Type to application/json', async () => {
    localStorage.setItem('token', 'my-token');
    mockOk([]);
    const api = await getApi();
    await api.categories.list();
    const [, options] = mockFetch.mock.calls[0]!;
    expect(options.headers['Content-Type']).toBe('application/json');
  });

  it('should remove token and call the unauthorized handler on 401 response', async () => {
    localStorage.setItem('token', 'expired-token');
    mockError(401, { error: INVALID_TOKEN_MESSAGE });
    const api = await getApi();
    const onUnauthorized = vi.fn();
    api.setUnauthorizedHandler(onUnauthorized);

    const error = await api.categories.list().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(api.ApiError);
    expect(error).toMatchObject({ status: 401, message: INVALID_TOKEN_MESSAGE });
    expect(localStorage.getItem('token')).toBeNull();
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('should keep a newer token when a 401 arrives for a request sent with an older one', async () => {
    localStorage.setItem('token', 'old-token');
    let resolveFetch: (response: unknown) => void = () => {};
    mockFetch.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }),
    );
    const api = await getApi();
    const onUnauthorized = vi.fn();
    api.setUnauthorizedHandler(onUnauthorized);

    const pending = api.categories.list().catch((e: unknown) => e);
    // The admin signs in again while the old request is still in flight
    localStorage.setItem('token', 'new-token');
    resolveFetch({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ error: INVALID_TOKEN_MESSAGE }),
    });

    expect(await pending).toMatchObject({ status: 401, message: INVALID_TOKEN_MESSAGE });
    expect(localStorage.getItem('token')).toBe('new-token');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it.each([
    ['a number of seconds', '42', 42],
    ['an HTTP date, which the backend never sends', 'Wed, 21 Oct 2026 07:28:00 GMT', undefined],
    ['no Retry-After header', null, undefined],
  ])('should keep the Retry-After of a 429 with %s', async (_case, header, seconds) => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      json: () => Promise.resolve({ error: 'Too many requests' }),
      headers: { get: (key: string) => (key.toLowerCase() === 'retry-after' ? header : null) },
    });
    const api = await getApi();

    const error = await api.publicApi.getSettings().catch((e: unknown) => e);

    expect(error).toMatchObject({
      status: 429,
      message: 'Too many requests',
      retryAfterSeconds: seconds,
    });
  });

  it('should not call the unauthorized handler on a 401 from auth.login', async () => {
    mockError(401, { error: 'Invalid email or password' });
    const api = await getApi();
    const onUnauthorized = vi.fn();
    api.setUnauthorizedHandler(onUnauthorized);

    await expect(api.auth.login('a@b.c', 'wrong')).rejects.toThrow('Invalid email or password');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('should not call the unauthorized handler on a 401 without token', async () => {
    mockError(401, { error: 'Unauthorized' });
    const api = await getApi();
    const onUnauthorized = vi.fn();
    api.setUnauthorizedHandler(onUnauthorized);

    await expect(api.categories.list()).rejects.toThrow('Unauthorized');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('should keep the server message and the token on a 400 response', async () => {
    localStorage.setItem('token', 'my-token');
    mockError(400, { error: 'Mot de passe actuel incorrect' });
    const api = await getApi();
    const onUnauthorized = vi.fn();
    api.setUnauthorizedHandler(onUnauthorized);

    const error = await api.settings
      .updateProfile({ currentPassword: 'wrong', newPassword: 'new' })
      .catch((e: unknown) => e);

    expect(error).toMatchObject({ status: 400, message: 'Mot de passe actuel incorrect' });
    expect(localStorage.getItem('token')).toBe('my-token');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  describe('validation issues of a 400', () => {
    async function failedRequest(status: number, body: unknown) {
      mockError(status, body);
      const api = await getApi();
      return (await api.units.list().catch((e: unknown) => e)) as InstanceType<typeof api.ApiError>;
    }

    it('lists the path and code of each issue, without the English message of zod', async () => {
      const error = await failedRequest(400, {
        error: 'Validation error',
        details: [
          {
            path: 'body.ingredients.1.quantity',
            code: 'too_small',
            message: 'Too small: expected number to be >0',
          },
          { path: 'body.name', code: 'too_small', message: 'Too small' },
        ],
      });

      expect(error.message).toBe('Validation error');
      expect(readValidationIssues(error)).toEqual([
        { path: 'body.ingredients.1.quantity', code: 'too_small' },
        { path: 'body.name', code: 'too_small' },
      ]);
    });

    it('is empty for a 400 without details', async () => {
      const error = await failedRequest(400, { error: 'Validation error' });
      expect(readValidationIssues(error)).toEqual([]);
    });

    it('leaves out details of another shape, such as the unresolved references of an import', async () => {
      const error = await failedRequest(400, {
        error: 'Unknown references',
        details: [
          { line: 2, kind: 'bottle', name: 'Rum' },
          'body.name',
          null,
          { path: 'body.name', code: 3 },
        ],
      });
      expect(readValidationIssues(error)).toEqual([]);
    });

    it('is empty when details is not a list, such as the code of an import parse error', async () => {
      const error = await failedRequest(400, {
        error: 'Too many rows',
        details: { code: 'tooManyRows', max: 2000 },
      });
      expect(readValidationIssues(error)).toEqual([]);
    });

    it('is empty for a 400 whose body is not JSON', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('<html>400 Bad Request</html>', { status: 400 }),
      );
      const api = await getApi();
      const error = (await api.units.list().catch((e: unknown) => e)) as InstanceType<
        typeof api.ApiError
      >;

      expect(error.status).toBe(400);
      expect(readValidationIssues(error)).toEqual([]);
    });

    it('is empty for another status, even with details', async () => {
      const error = await failedRequest(409, {
        error: 'In use',
        details: [{ path: 'body.name', code: 'custom' }],
      });
      expect(readValidationIssues(error)).toEqual([]);
    });

    it('is empty for non-ApiError values', () => {
      const plain = new Error('Boom');
      expect(readValidationIssues(plain)).toEqual([]);
      expect(readUnresolvedReferences(plain)).toEqual([]);
      expect(readUnknownReferences(plain)).toEqual([]);
      expect(readForeignPreferences(plain)).toEqual([]);
      expect(readUnsettledPreferences(plain)).toEqual([]);
      expect(readMissingExportSources(plain)).toBeNull();
    });

    it('lists the unresolved references of an import, and only those', async () => {
      const error = await failedRequest(400, {
        error: 'The recipe cannot be imported',
        details: [
          { line: 1, kind: 'unit', name: 'cl' },
          { line: 0, kind: 'unit', name: null },
          { line: -1, kind: 'bottle', name: 'Rum' },
          { line: 1.5, kind: 'bottle', name: 'Rum' },
          { line: 2, kind: 'bottle', name: 3 },
          { line: 2, field: 'unitId', id: 4 },
          null,
        ],
      });
      expect(readUnresolvedReferences(error)).toEqual([
        { line: 1, kind: 'unit', name: 'cl' },
        { line: 0, kind: 'unit', name: null },
      ]);
      expect(readUnknownReferences(error)).toEqual([{ line: 2, field: 'unitId', id: 4 }]);
      expect(readValidationIssues(error)).toEqual([]);
    });

    it('lists the unknown references of a recipe, and leaves out a malformed one', async () => {
      const error = await failedRequest(400, {
        error: 'A recipe line names a unit that does not exist',
        details: [
          { line: 2, field: 'ingredientId', id: 7 },
          { line: '2', field: 'unitId', id: 4 },
          { line: 0, field: 'unitId' },
        ],
      });
      expect(readUnknownReferences(error)).toEqual([{ line: 2, field: 'ingredientId', id: 7 }]);
    });

    it('lists the foreign preferences of a recipe, and only those', async () => {
      const details = [
        { line: 1, categoryId: 1, bottleId: 2 },
        { line: 3, categoryId: 1, bottleId: 4 },
        { line: -1, categoryId: 1, bottleId: 2 },
        { line: 0, categoryId: null, bottleId: 2 },
        { line: 0, categoryId: 1 },
        { line: 2, field: 'preferredBottleIds', id: 4 },
        null,
      ];
      const error = await failedRequest(400, { error: 'Refused', details });
      expect(readForeignPreferences(error)).toEqual([
        { line: 1, categoryId: 1, bottleId: 2 },
        { line: 3, categoryId: 1, bottleId: 4 },
      ]);
      expect(readUnknownReferences(error)).toEqual([
        { line: 2, field: 'preferredBottleIds', id: 4 },
      ]);
      expect(
        readForeignPreferences(await failedRequest(409, { error: 'In use', details })),
      ).toEqual([]);
    });

    it('lists the preferences an import leaves unsettled, and only those', async () => {
      const details = [
        { line: 1, preferredIndex: 0, name: 'Havana' },
        { line: 1, preferredIndex: -1, name: 'Havana' },
        { line: 1, name: 'Havana' },
        { line: 1, preferredIndex: 0, name: null },
        { line: 0, kind: 'bottle', name: 'Clairin' },
        null,
      ];
      const error = await failedRequest(400, { error: 'Refused', details });
      expect(readUnsettledPreferences(error)).toEqual([
        { line: 1, preferredIndex: 0, name: 'Havana' },
      ]);
      expect(readUnresolvedReferences(error)).toEqual([
        { line: 0, kind: 'bottle', name: 'Clairin' },
      ]);
      expect(readForeignPreferences(error)).toEqual([]);
      const conflict = await failedRequest(409, { error: 'In use', details });
      expect(readUnsettledPreferences(conflict)).toEqual([]);
    });

    it('reads the recipe lines that block an export, from a 409 only', async () => {
      const details = {
        cocktails: [
          {
            id: 4,
            name: 'Mojito',
            lines: [{ line: 1, sourceType: 'BOTTLE', quantity: 2, unitAbbreviation: 'cl' }],
          },
        ],
      };
      const blocked = await failedRequest(409, { error: 'Not possible', details });
      expect(readMissingExportSources(blocked)).toEqual(details);

      const badRequest = await failedRequest(400, { error: 'Validation error', details });
      expect(readMissingExportSources(badRequest)).toBeNull();
    });

    it.each([
      ['no details', undefined],
      ['no cocktail', { cocktails: [] }],
      ['the impact of a deletion', { cocktails: [{ id: 4, name: 'Mojito', removedLines: 1 }] }],
    ])('reads no blocking line from a 409 with %s', async (_case, details) => {
      const error = await failedRequest(409, { error: 'Conflict', details });
      expect(readMissingExportSources(error)).toBeNull();
    });

    it('reads no references for another status', async () => {
      const error = await failedRequest(409, {
        error: 'In use',
        details: [{ line: 0, field: 'unitId', id: 4 }],
      });
      expect(readUnknownReferences(error)).toEqual([]);
      expect(readUnresolvedReferences(error)).toEqual([]);
    });
  });

  it('should send the UI language in Accept-Language', async () => {
    mockOk([]);
    mockOk([]);
    const api = await getApi();

    await api.publicApi.listMenus();
    await i18n.changeLanguage('fr');
    await api.publicApi.listMenus();

    expect(mockFetch.mock.calls[0]![1]!.headers['Accept-Language']).toBe('en');
    expect(mockFetch.mock.calls[1]![1]!.headers['Accept-Language']).toBe('fr');
  });

  // English (UK) has no messages of its own (resolvedLanguage is "en"), but the import reads its
  // dates day first: the server must receive the chosen code.
  it('should send en-GB in Accept-Language when English (UK) is chosen', async () => {
    mockOk([]);
    const api = await getApi();

    await i18n.changeLanguage('en-GB');
    await api.publicApi.listMenus();

    expect(i18n.resolvedLanguage).toBe('en');
    expect(mockFetch.mock.calls[0]![1]!.headers['Accept-Language']).toBe('en-GB');
  });

  it('should return undefined on a 204 response', async () => {
    localStorage.setItem('token', 'my-token');
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 204,
      json: () => Promise.reject(new Error('no body')),
    });
    const api = await getApi();
    await expect(api.categories.delete(1)).resolves.toBeUndefined();
  });

  it('should throw with error message from response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ error: 'Validation failed' }),
    });
    const api = await getApi();
    await expect(api.categories.list()).rejects.toThrow('Validation failed');
  });

  describe('when the answer carries no backend message', () => {
    const SERVER_UNAVAILABLE = 'The server is not responding, try again in a moment.';

    /** An answer of nginx or of another proxy in front of the backend: its own page, not JSON. */
    function mockProxyAnswer(status: number, body: string, contentType: string) {
      mockFetch.mockResolvedValueOnce(
        new Response(body, { status, headers: { 'Content-Type': contentType } }),
      );
    }

    it.each([
      [
        '502 HTML page of nginx while the backend is down',
        502,
        '<html><body><h1>502 Bad Gateway</h1></body></html>',
        'text/html',
      ],
      ['empty 502 of the Vite dev proxy while the backend is down', 502, '', 'text/plain'],
      ['503 plain text page of a proxy', 503, 'Service Unavailable', 'text/plain'],
      [
        '504 HTML page of nginx when the backend does not answer in time',
        504,
        '<html><body><h1>504 Gateway Time-out</h1></body></html>',
        'text/html',
      ],
      ['500 with no body, which is not JSON', 500, '', 'text/plain'],
    ])(
      'says the server is not responding after a %s, and keeps the status',
      async (_case, status, body, contentType) => {
        localStorage.setItem('token', 'my-token');
        mockProxyAnswer(status, body, contentType);
        const api = await getApi();
        const onUnauthorized = vi.fn();
        api.setUnauthorizedHandler(onUnauthorized);

        const error = await api.auth.me().catch((e: unknown) => e);

        expect(error).toBeInstanceOf(api.ApiError);
        expect(error).toMatchObject({ status, message: SERVER_UNAVAILABLE });
        expect(localStorage.getItem('token')).toBe('my-token');
        expect(onUnauthorized).not.toHaveBeenCalled();
      },
    );

    it('says it in the language chosen in the UI', async () => {
      await i18n.changeLanguage('fr');
      mockProxyAnswer(502, '<html><body><h1>502 Bad Gateway</h1></body></html>', 'text/html');
      const api = await getApi();

      await expect(api.categories.list()).rejects.toThrow(
        'Le serveur ne répond pas, réessayez dans un instant.',
      );
    });

    it('says it for a JSON answer of a 5xx without an error field', async () => {
      mockError(503, { status: 'unavailable' });
      const api = await getApi();

      await expect(api.categories.list()).rejects.toMatchObject({
        status: 503,
        message: SERVER_UNAVAILABLE,
      });
    });

    it('keeps the message the backend sent, whatever the status', async () => {
      mockError(502, { error: 'Backup restore in progress' });
      const api = await getApi();

      await expect(api.categories.list()).rejects.toMatchObject({
        status: 502,
        message: 'Backup restore in progress',
      });
    });

    describe('413 of nginx for a body over client_max_body_size', () => {
      const NGINX_413 = '<html><body><h1>413 Request Entity Too Large</h1></body></html>';

      it('says the file or request is too large, without a size, and keeps the status', async () => {
        localStorage.setItem('token', 'my-token');
        mockProxyAnswer(413, NGINX_413, 'text/html');
        const api = await getApi();

        const photo = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
        const error = await api.cocktails.uploadImage(1, photo).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(api.ApiError);
        expect(error).toMatchObject({ status: 413, message: 'The file or request is too large' });
        expect(localStorage.getItem('token')).toBe('my-token');
      });

      it('says it in the language chosen in the UI', async () => {
        await i18n.changeLanguage('fr');
        mockProxyAnswer(413, NGINX_413, 'text/html');
        const api = await getApi();

        await expect(api.categories.list()).rejects.toThrow(
          'Le fichier ou la requête est trop volumineux',
        );
      });

      it('keeps the message of the 413 the backend translated', async () => {
        mockError(413, { error: 'Le fichier ou la requête est trop volumineux' });
        const api = await getApi();

        // The UI is in English: a French message can only be the one the backend sent.
        await expect(api.categories.list()).rejects.toMatchObject({
          status: 413,
          message: 'Le fichier ou la requête est trop volumineux',
        });
      });
    });

    it.each([
      [
        '400 HTML page of nginx for headers too large',
        400,
        '<html><body><h1>400 Request Header Or Cookie Too Large</h1></body></html>',
        'text/html',
      ],
      [
        '403 HTML page of a proxy in front',
        403,
        '<html><body><h1>403 Forbidden</h1></body></html>',
        'text/html',
      ],
      ['404 plain text page of a proxy with no route', 404, '404 page not found', 'text/plain'],
      [
        '405 HTML page of a proxy in front',
        405,
        '<html><body><h1>405 Not Allowed</h1></body></html>',
        'text/html',
      ],
      ['empty 408 of Node when the body takes too long', 408, '', 'text/plain'],
      [
        '414 HTML page of nginx for a URL too long',
        414,
        '<html><body><h1>414 Request-URI Too Large</h1></body></html>',
        'text/html',
      ],
      ['empty 431 of Node for headers too large', 431, '', 'text/plain'],
    ])(
      'says the request could not be completed after a %s, with the status',
      async (_case, status, body, contentType) => {
        mockProxyAnswer(status, body, contentType);
        const api = await getApi();

        await expect(api.categories.list()).rejects.toMatchObject({
          status,
          message: `The request could not be completed (error ${status}).`,
        });
      },
    );

    it('says a 4xx is incomplete in the language chosen in the UI', async () => {
      await i18n.changeLanguage('fr');
      mockProxyAnswer(
        414,
        '<html><body><h1>414 Request-URI Too Large</h1></body></html>',
        'text/html',
      );
      const api = await getApi();

      await expect(api.categories.list()).rejects.toThrow(
        "La requête n'a pas abouti (erreur 414).",
      );
    });

    it('still ends the session on a 401 that is not JSON', async () => {
      localStorage.setItem('token', 'my-token');
      mockProxyAnswer(
        401,
        '<html><body><h1>401 Authorization Required</h1></body></html>',
        'text/html',
      );
      const api = await getApi();
      const onUnauthorized = vi.fn();
      api.setUnauthorizedHandler(onUnauthorized);

      await expect(api.categories.list()).rejects.toMatchObject({
        status: 401,
        message: 'The request could not be completed (error 401).',
      });
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
    });

    it('lets a network error through unchanged', async () => {
      const networkError = new TypeError('Failed to fetch');
      mockFetch.mockRejectedValueOnce(networkError);
      const api = await getApi();

      await expect(api.categories.list()).rejects.toBe(networkError);
    });
  });

  it('should not include auth header when no token', async () => {
    mockOk([]);
    const api = await getApi();
    await api.publicApi.listMenus();
    const [, options] = mockFetch.mock.calls[0]!;
    expect(options.headers['Authorization']).toBeUndefined();
  });
});

describe('request cancellation', () => {
  it('should hand the signal of a read to fetch', async () => {
    mockFetch.mockResolvedValueOnce(Response.json([]));
    const api = await getApi();
    const { signal } = new AbortController();

    await api.bottles.list(signal);

    expect(mockFetch.mock.calls[0]![1]!.signal).toBe(signal);
  });

  it('should reject an abandoned request with the abort error, not an ApiError', async () => {
    const controller = new AbortController();
    mockFetch.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    const api = await getApi();

    const pending = api.units.list(controller.signal).catch((e: unknown) => e);
    controller.abort();

    const error = await pending;
    expect(error).toMatchObject({ name: 'AbortError' });
    expect(error).not.toBeInstanceOf(api.ApiError);
  });

  it('should not end the session when the request is abandoned while its 401 body is read', async () => {
    localStorage.setItem('token', 'my-token');
    const controller = new AbortController();
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: () => {
        controller.abort();
        return Promise.reject(controller.signal.reason);
      },
    });
    const api = await getApi();
    const onUnauthorized = vi.fn();
    api.setUnauthorizedHandler(onUnauthorized);

    const error = await api.units.list(controller.signal).catch((e: unknown) => e);

    expect(error).toMatchObject({ name: 'AbortError' });
    expect(localStorage.getItem('token')).toBe('my-token');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('should send reads without a signal as before', async () => {
    mockOk([]);
    const api = await getApi();

    await api.units.list();

    expect(mockFetch.mock.calls[0]![1]!.signal).toBeUndefined();
  });
});

describe('auth API', () => {
  it('should call POST /auth/login', async () => {
    mockOk({ token: 'jwt', user: { id: 1, email: 'a@b.c' } });
    const api = await getApi();
    await api.auth.login('a@b.c', 'pass');
    const [url, opts] = mockFetch.mock.calls[0]!;
    expect(url).toBe('/api/auth/login');
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body)).toEqual({ email: 'a@b.c', password: 'pass' });
  });

  it('should call GET /auth/me', async () => {
    localStorage.setItem('token', 'tok');
    mockOk({ id: 1, email: 'a@b.c' });
    const api = await getApi();
    await api.auth.me();
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/auth/me');
  });
});

describe('categories API', () => {
  it('should call CRUD endpoints', async () => {
    const api = await getApi();

    mockOk([]);
    await api.categories.list();
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/categories');

    mockOk({});
    await api.categories.create({ name: 'Vodka', type: 'SPIRIT' });
    expect(mockFetch.mock.calls[1]![1]!.method).toBe('POST');

    mockOk({});
    await api.categories.update(1, { name: 'Gin' });
    expect(mockFetch.mock.calls[2]![1]!.method).toBe('PUT');

    mockOk({ message: 'ok' });
    await api.categories.delete(1);
    expect(mockFetch.mock.calls[3]![1]!.method).toBe('DELETE');
  });
});

describe('forced deletion', () => {
  it.each(['bottles', 'categories', 'ingredients'] as const)(
    'adds ?force=true to a forced %s deletion only',
    async (resource) => {
      const api = await getApi();

      mockOk({ message: 'ok', deleted: true, impact: { cocktails: [], bottles: [] } });
      await api[resource].delete(3);
      mockOk({ message: 'ok', deleted: true, impact: { cocktails: [], bottles: [] } });
      await api[resource].delete(3, { force: true });

      expect(mockFetch.mock.calls.map(([url, init]) => `${init.method} ${url}`)).toEqual([
        `DELETE /api/${resource}/3`,
        `DELETE /api/${resource}/3?force=true`,
      ]);
    },
  );
});

describe('bottles API', () => {
  it.each([
    ['its version', { 'X-Stock-Version': 'v1' }, 'v1'],
    // The server refuses an export without a version
    ['an empty version when the server sends none', {}, ''],
  ])('should list the stock with %s', async (_case, headers, version) => {
    mockFetch.mockResolvedValueOnce(Response.json([{ id: 3 }], { headers }));
    const api = await getApi();
    expect(await api.bottles.list()).toEqual({ bottles: [{ id: 3 }], version });
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/bottles');
  });

  it('should call CRUD endpoints', async () => {
    const api = await getApi();
    mockOk({});
    await api.bottles.create({ name: 'Test', categoryId: 1, capacityMl: 700 });
    expect(mockFetch.mock.calls[0]![1]!.method).toBe('POST');

    mockOk({});
    await api.bottles.update(1, { name: 'Updated' });
    expect(mockFetch.mock.calls[1]![1]!.method).toBe('PUT');

    mockOk({ message: 'ok' });
    await api.bottles.delete(1);
    expect(mockFetch.mock.calls[2]![1]!.method).toBe('DELETE');
  });
});

describe('bottles.exportFile', () => {
  it('downloads the export of the given bottles under the server filename', async () => {
    localStorage.setItem('token', 'tok');
    const fakeBlob = new Blob(['[]'], { type: 'application/json' });
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      blob: () => Promise.resolve(fakeBlob),
      headers: { get: () => 'attachment; filename="bottles.json"' },
    });
    const downloads = mockDownload();

    const api = await getApi();
    await api.bottles.exportFile({ ids: [7, 2, 5], stockVersion: 'v1', format: 'json' });

    const [url, opts] = mockFetch.mock.calls[0]!;
    expect(url).toBe('/api/bottles/export');
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body)).toEqual({
      format: 'json',
      ids: [7, 2, 5],
      stockVersion: 'v1',
    });
    expect(opts.headers['Authorization']).toBe('Bearer tok');
    expect(downloads).toEqual(['bottles.json']);
  });

  it('saves the CSV export as received, byte order mark included', async () => {
    const csv = new Blob([new Uint8Array([0xef, 0xbb, 0xbf]), 'name,categoryName\n'], {
      type: 'text/csv',
    });
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      blob: () => Promise.resolve(csv),
      headers: { get: () => 'attachment; filename="bottles.csv"' },
    });
    mockDownload();
    const createObjectURL = vi.spyOn(URL, 'createObjectURL');

    const api = await getApi();
    await api.bottles.exportFile({ ids: [1], stockVersion: 'v1', format: 'csv' });

    const saved = createObjectURL.mock.calls[0]![0]! as Blob;
    expect([...new Uint8Array(await saved.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  it('triggers the unauthorized handler on 401', async () => {
    localStorage.setItem('token', 'expired-token');
    mockError(401, { error: INVALID_TOKEN_MESSAGE });
    const api = await getApi();
    const onUnauthorized = vi.fn();
    api.setUnauthorizedHandler(onUnauthorized);

    await expect(
      api.bottles.exportFile({ ids: [1], stockVersion: 'v1', format: 'csv' }),
    ).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});

describe('ingredients API', () => {
  it('should call all endpoints', async () => {
    const api = await getApi();
    mockOk([]);
    await api.ingredients.list();
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/ingredients');

    mockOk({});
    await api.ingredients.create({ name: 'Lime' });
    mockOk({});
    await api.ingredients.update(1, { name: 'Lemon' });
    mockOk({ message: 'ok' });
    await api.ingredients.delete(1);
    mockOk({ message: 'OK', updated: 5, ids: [] });
    await api.ingredients.bulkAvailability({ available: true });
    expect(mockFetch.mock.calls[4]![0]!).toBe('/api/ingredients/bulk-availability');
    expect(mockFetch.mock.calls[4]![1]!.method).toBe('POST');
  });

  it('should preview a switch of every ingredient, or of the given ones', async () => {
    const api = await getApi();
    mockOk({ ingredientIds: [], cocktails: [] });
    await api.ingredients.availabilityImpact(false);
    mockOk({ ingredientIds: [], cocktails: [] });
    await api.ingredients.availabilityImpact(true, [3, 8]);

    expect(mockFetch.mock.calls[0]![0]!).toBe(
      '/api/ingredients/availability-impact?available=false',
    );
    expect(mockFetch.mock.calls[1]![0]!).toBe(
      '/api/ingredients/availability-impact?available=true&ids=3%2C8',
    );
  });
});

describe('units API', () => {
  it('should call all endpoints', async () => {
    const api = await getApi();
    mockOk([]);
    await api.units.list();
    mockOk({});
    await api.units.create({ name: 'cl', abbreviation: 'cl' });
    mockOk({});
    await api.units.update(1, { name: 'ml' });
    mockOk({ message: 'ok' });
    await api.units.delete(1);
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });
});

describe('cocktails API', () => {
  it('should call CRUD and special endpoints', async () => {
    const api = await getApi();
    mockOk([]);
    await api.cocktails.list();
    mockOk({});
    await api.cocktails.get(1);
    mockOk({});
    await api.cocktails.create({ name: 'Mojito' });
    mockOk({});
    await api.cocktails.update(1, { name: 'Negroni' });
    mockOk({ message: 'ok' });
    await api.cocktails.delete(1);
    mockAttachment({ version: 1 }, 'attachment; filename="cocktail-mojito.json"');
    await api.cocktails.exportRecipe(1);
    expect(mockFetch.mock.calls[5]![0]!).toBe('/api/cocktails/1/export');
  });

  it('should return the export with the file name chosen by the server', async () => {
    const api = await getApi();
    mockAttachment({ version: 1 }, 'attachment; filename="cocktail-pina-colada.json"');

    const file = await api.cocktails.exportRecipe(7);

    expect(file).toEqual({ filename: 'cocktail-pina-colada.json', data: { version: 1 } });
  });

  it('should fall back on the id-based export name without a Content-Disposition header', async () => {
    const api = await getApi();
    mockAttachment({ version: 1 }, null);

    const file = await api.cocktails.exportRecipe(42);

    expect(file.filename).toBe('cocktail-42.json');
  });

  it('should export several cocktails in one request', async () => {
    const api = await getApi();
    const files = [{ filename: 'cocktail-mojito.json', data: { version: 1 } }];
    mockOk(files);

    expect(await api.cocktails.exportRecipes([3, 1])).toEqual(files);

    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe('/api/cocktails/export');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ ids: [3, 1] });
  });

  it('should upload image with FormData', async () => {
    mockOk({});
    const api = await getApi();
    const file = new File(['img'], 'test.jpg', { type: 'image/jpeg' });
    await api.cocktails.uploadImage(1, file);
    const [url, opts] = mockFetch.mock.calls[0]!;
    expect(url).toBe('/api/cocktails/1/image');
    expect(opts.method).toBe('POST');
    expect(opts.body).toBeInstanceOf(FormData);
    // FormData should NOT have Content-Type set (browser sets it with boundary)
    expect(opts.headers['Content-Type']).toBeUndefined();
  });

  it('should call import preview and confirm', async () => {
    const api = await getApi();
    mockOk({});
    await api.cocktails.importPreview({
      version: 1,
      exportedAt: '',
      cocktail: {
        name: 'X',
        description: null,
        notes: null,
        tags: [],
        ingredients: [],
        instructions: [],
      },
    });
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/cocktails/import/preview');

    mockOk({});
    await api.cocktails.importConfirm({
      recipe: {
        version: 1,
        exportedAt: '',
        cocktail: {
          name: 'X',
          description: null,
          notes: null,
          tags: [],
          ingredients: [],
          instructions: [],
        },
      },
      resolutions: {},
    });
    expect(mockFetch.mock.calls[1]![0]!).toBe('/api/cocktails/import/confirm');
  });
});

describe('menus API', () => {
  it('should call all endpoints', async () => {
    const api = await getApi();
    mockOk([]);
    await api.menus.list();
    mockOk({});
    await api.menus.get(1);
    mockOk({});
    await api.menus.create({ name: 'Test', slug: 'test' });
    mockOk({});
    await api.menus.update(1, { name: 'Updated' });
    mockOk({ message: 'ok' });
    await api.menus.delete(1);
    expect(mockFetch).toHaveBeenCalledTimes(5);
  });
});

describe('menuBottles API', () => {
  it('should call all endpoints', async () => {
    const api = await getApi();
    mockOk({});
    await api.menuBottles.update(1, { position: 0 });
    mockOk({ message: 'ok', added: 1, removed: 0 });
    await api.menuBottles.sync(1);
    expect(mockFetch.mock.calls[1]![0]!).toBe('/api/menu-bottles/menu/1/sync');
  });

  it('should reorder every entry of a menu in one request', async () => {
    const api = await getApi();
    mockOk({ message: 'ok' });
    await api.menuBottles.reorder(5, { ids: [12, 7, 9], compositionVersion: 'v1' });

    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe('/api/menu-bottles/menu/5/reorder');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ ids: [12, 7, 9], compositionVersion: 'v1' });
  });

  it('should list, create and lift the exclusions of a system menu', async () => {
    const api = await getApi();
    mockOk([]);
    await api.menuBottles.exclusions(5);
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/menu-bottles/menu/5/exclusions');

    mockOk({ message: 'ok' });
    await api.menuBottles.exclude(5, [3, 4]);
    const [excludeUrl, excludeInit] = mockFetch.mock.calls[1]!;
    expect(excludeUrl).toBe('/api/menu-bottles/menu/5/exclusions');
    expect(excludeInit.method).toBe('POST');
    expect(JSON.parse(excludeInit.body)).toEqual({ bottleIds: [3, 4] });

    mockOk({ message: 'ok' });
    await api.menuBottles.restore(5, [3, 4]);
    const [restoreUrl, restoreInit] = mockFetch.mock.calls[2]!;
    expect(restoreUrl).toBe('/api/menu-bottles/menu/5/exclusions/restore');
    expect(restoreInit.method).toBe('POST');
    expect(JSON.parse(restoreInit.body)).toEqual({ bottleIds: [3, 4] });
  });

  it('should change several entries of a menu in one request', async () => {
    const api = await getApi();
    mockOk({ message: 'ok' });
    await api.menuBottles.updateEntries(5, [12, 7], { menuSectionId: null });

    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe('/api/menu-bottles/menu/5/entries');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({ ids: [12, 7], menuSectionId: null });
  });

  it('should add bottles to, and remove entries from, a personal menu in one request each', async () => {
    const api = await getApi();
    mockOk({ message: 'ok' });
    await api.menuBottles.addBottles(5, [3, 4]);
    const [addUrl, addInit] = mockFetch.mock.calls[0]!;
    expect(addUrl).toBe('/api/menu-bottles/menu/5/entries');
    expect(addInit.method).toBe('POST');
    expect(JSON.parse(addInit.body)).toEqual({ bottleIds: [3, 4] });

    mockOk({ message: 'ok' });
    await api.menuBottles.removeEntries(5, [12, 7]);
    const [removeUrl, removeInit] = mockFetch.mock.calls[1]!;
    expect(removeUrl).toBe('/api/menu-bottles/menu/5/entries/remove');
    expect(removeInit.method).toBe('POST');
    expect(JSON.parse(removeInit.body)).toEqual({ ids: [12, 7] });
  });
});

describe('menuSections API', () => {
  it('should call all endpoints', async () => {
    const api = await getApi();
    mockOk({});
    await api.menuSections.create(1, { name: 'Section' });
    mockOk({});
    await api.menuSections.update(1, { name: 'Updated' });
    mockOk({ message: 'ok' });
    await api.menuSections.delete(1);
    expect(mockFetch.mock.calls[2]![0]!).toBe('/api/menu-sections/sections/1');

    mockOk({ message: 'ok' });
    await api.menuSections.reorder(1, { sectionIds: [1, 2, 3], compositionVersion: 'v1' });
    const [reorderUrl, reorderInit] = mockFetch.mock.calls[3]!;
    expect(reorderUrl).toBe('/api/menu-sections/menu/1/sections/reorder');
    expect(JSON.parse(reorderInit.body)).toEqual({
      sectionIds: [1, 2, 3],
      compositionVersion: 'v1',
    });
  });
});

describe('public API', () => {
  it('should call all endpoints', async () => {
    const api = await getApi();
    mockOk([]);
    await api.publicApi.listMenus();
    mockOk({});
    await api.publicApi.getMenu('summer');
    expect(mockFetch.mock.calls[1]![0]!).toBe('/api/public/menus/summer');

    mockOk({});
    await api.publicApi.getCocktail(1);
    mockAttachment({}, 'attachment; filename="cocktail-negroni.json"');
    const file = await api.publicApi.exportCocktail(1);
    expect(mockFetch.mock.calls[3]![0]!).toBe('/api/public/cocktails/1/export');
    expect(file.filename).toBe('cocktail-negroni.json');

    mockOk({});
    await api.publicApi.getSettings();
    expect(mockFetch.mock.calls[4]![0]!).toBe('/api/public/settings');
  });
});

describe('shortages API', () => {
  it('should call list endpoint', async () => {
    mockOk([]);
    const api = await getApi();
    await api.shortages.list();
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/shortages');
  });
});

describe('availability API', () => {
  it('should call the endpoint', async () => {
    const api = await getApi();
    mockOk({});
    await api.availability.getAllCocktails();
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/availability/cocktails');
  });
});

describe('settings API', () => {
  it('should call all endpoints', async () => {
    const api = await getApi();
    mockOk({ siteName: 'Bar', siteIcon: '' });
    const { signal } = new AbortController();
    await api.settings.get(signal);
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/settings');
    expect(mockFetch.mock.calls[0]![1]!.signal).toBe(signal);

    mockOk({});
    await api.settings.update({ siteName: 'New', siteIcon: '🍸' });
    expect(mockFetch.mock.calls[1]![1]!.method).toBe('PUT');

    mockOk({ id: 1, email: 'a@b.c' });
    await api.settings.updateProfile({ email: 'new@b.c' });
    expect(mockFetch.mock.calls[2]![0]!).toBe('/api/settings/profile');
  });
});

describe('categoryTypes API', () => {
  it('should call all endpoints', async () => {
    const api = await getApi();
    mockOk([]);
    await api.categoryTypes.list();
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/category-types');

    mockOk({});
    await api.categoryTypes.create({ name: 'SPIRIT' });
    expect(mockFetch.mock.calls[1]![1]!.method).toBe('POST');

    mockOk({});
    await api.categoryTypes.update('SPIRIT', { color: 'blue' });
    expect(mockFetch.mock.calls[2]![0]!).toBe('/api/category-types/SPIRIT');

    mockOk({ message: 'ok' });
    await api.categoryTypes.delete('SPIRIT');
    expect(mockFetch.mock.calls[3]![1]!.method).toBe('DELETE');
  });

  it('should send a name with surrounding spaces as it is, encoded in the path', async () => {
    const api = await getApi();
    mockOk({});
    await api.categoryTypes.update(' SPIRIT ', { color: 'blue' });
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/category-types/%20SPIRIT%20');

    mockOk({ message: 'ok' });
    await api.categoryTypes.delete(' SPIRIT ');
    expect(mockFetch.mock.calls[1]![0]!).toBe('/api/category-types/%20SPIRIT%20');
  });

  // An empty path segment cannot be addressed: the empty name goes in the query.
  it('should send the empty name in the query', async () => {
    const api = await getApi();
    mockOk({});
    await api.categoryTypes.update('', { color: 'blue' });
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/category-types?name=');
    expect(mockFetch.mock.calls[0]![1]!.method).toBe('PUT');

    mockOk({ message: 'ok' });
    await api.categoryTypes.delete('');
    expect(mockFetch.mock.calls[1]![0]!).toBe('/api/category-types?name=');
    expect(mockFetch.mock.calls[1]![1]!.method).toBe('DELETE');
  });

  // The browser resolves the dot segments: '/category-types/..' would become '/'.
  it.each(['.', '..'])('should send the name %s in the query', async (name) => {
    const api = await getApi();
    mockOk({});
    await api.categoryTypes.update(name, { color: 'blue' });
    expect(mockFetch.mock.calls[0]![0]!).toBe(`/api/category-types?name=${name}`);

    mockOk({ message: 'ok' });
    await api.categoryTypes.delete(name);
    expect(mockFetch.mock.calls[1]![0]!).toBe(`/api/category-types?name=${name}`);
  });

  it('should keep in the path a name that only contains dots', async () => {
    const api = await getApi();
    mockOk({});
    await api.categoryTypes.update('...', { color: 'blue' });
    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/category-types/...');
  });
});

describe('backup API', () => {
  it('exportBackup triggers download on success with Content-Disposition filename', async () => {
    localStorage.setItem('token', 'tok');
    const fakeBlob = new Blob(['zip-data'], { type: 'application/zip' });
    const mockHeaders = new Map([
      ['content-disposition', 'attachment; filename=backup-2024-01-01.zip'],
    ]);
    mockFetch.mockResolvedValueOnce({
      ok: true,
      blob: () => Promise.resolve(fakeBlob),
      headers: {
        get: (key: string) => mockHeaders.get(key.toLowerCase()) ?? null,
      },
    });

    const downloads = mockDownload();

    const api = await getApi();
    await api.backup.exportBackup();

    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/backup/export');
    expect(mockFetch.mock.calls[0]![1]!.headers['Authorization']).toBe('Bearer tok');
    expect(URL.createObjectURL).toHaveBeenCalledWith(fakeBlob);
    expect(downloads).toEqual(['backup-2024-01-01.zip']);
  });

  it('exportBackup uses fallback filename when no Content-Disposition header', async () => {
    const fakeBlob = new Blob(['zip'], { type: 'application/zip' });
    mockFetch.mockResolvedValueOnce({
      ok: true,
      blob: () => Promise.resolve(fakeBlob),
      headers: { get: () => null },
    });

    const downloads = mockDownload();

    const api = await getApi();
    await api.backup.exportBackup();

    // Fallback filename matches pattern backup-YYYY-MM-DD.zip
    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toMatch(/^backup-\d{4}-\d{2}-\d{2}\.zip$/);
  });

  it('exportBackup throws error when response is not ok', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: 'Server error' }),
    });

    const api = await getApi();
    await expect(api.backup.exportBackup()).rejects.toThrow('Server error');
  });

  it('exportBackup says the server is not responding when the error response has no message', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: () => Promise.reject(new Error('not json')),
    });

    const api = await getApi();
    await expect(api.backup.exportBackup()).rejects.toMatchObject({
      status: 503,
      message: 'The server is not responding, try again in a moment.',
    });
  });

  it('importBackup sends FormData and returns json on success', async () => {
    localStorage.setItem('token', 'tok');
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ imported: true }),
    });

    const api = await getApi();
    const file = new File(['backup-content'], 'backup.zip', { type: 'application/zip' });
    const result = await api.backup.importBackup(file);

    expect(mockFetch.mock.calls[0]![0]!).toBe('/api/backup/import');
    const [, opts] = mockFetch.mock.calls[0]!;
    expect(opts.method).toBe('POST');
    expect(opts.body).toBeInstanceOf(FormData);
    expect(opts.headers['Authorization']).toBe('Bearer tok');
    expect(opts.headers['Content-Type']).toBeUndefined();
    expect(result).toEqual({ imported: true });
  });

  it('importBackup throws error when response is not ok', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ error: 'Invalid backup file' }),
    });

    const api = await getApi();
    const file = new File(['bad'], 'bad.zip', { type: 'application/zip' });
    await expect(api.backup.importBackup(file)).rejects.toThrow('Invalid backup file');
  });

  it('exportBackup triggers the unauthorized handler on 401', async () => {
    localStorage.setItem('token', 'expired-token');
    mockError(401, { error: INVALID_TOKEN_MESSAGE });
    const api = await getApi();
    const onUnauthorized = vi.fn();
    api.setUnauthorizedHandler(onUnauthorized);

    await expect(api.backup.exportBackup()).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('importBackup triggers the unauthorized handler on 401', async () => {
    localStorage.setItem('token', 'expired-token');
    mockError(401, { error: INVALID_TOKEN_MESSAGE });
    const api = await getApi();
    const onUnauthorized = vi.fn();
    api.setUnauthorizedHandler(onUnauthorized);

    const file = new File(['x'], 'x.zip', { type: 'application/zip' });
    await expect(api.backup.importBackup(file)).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('importBackup gives the status in a translated message when the error response has none', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: () => Promise.reject(new Error('not json')),
    });

    const api = await getApi();
    const file = new File(['x'], 'x.zip', { type: 'application/zip' });
    await expect(api.backup.importBackup(file)).rejects.toMatchObject({
      status: 422,
      message: 'The request could not be completed (error 422).',
    });
  });
});
