import { Buffer } from 'node:buffer';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { backup, bottles, categories, cocktails, units } from '../../services/api';
import { buildCocktail, buildUnit } from '../factories';
import { server } from './server';
import {
  captureRequest,
  captureUploads,
  errorResponse,
  holdApiResponse,
  mockApiError,
  mockApiPending,
  mockApiResponse,
  mockItemInUse,
  mockNetworkError,
  mockProxyError,
  pendingResponse,
  readJsonObject,
  rejectNextFetch,
} from './utils';

describe('fake backend', () => {
  it('answers the requests of services/api.ts with the default data', async () => {
    const list = await units.list();

    expect(list.map((unit) => unit.abbreviation)).toEqual(['cl', 'ml']);
  });

  it('answers a creation with the body it received and a new id', async () => {
    const created = await categories.create({ name: 'Mezcal', type: 'SPIRIT' });

    expect(created).toEqual({ id: 1001, name: 'Mezcal', type: 'SPIRIT' });
  });

  it('serves the response a test sets, then the default one again in the next test', async () => {
    mockApiResponse('get', '/api/units', [buildUnit({ name: 'Once' })]);

    expect((await units.list())[0]!.name).toBe('Once');
  });

  it('refuses to delete an item in use unless the deletion is forced', async () => {
    const impact = {
      cocktails: [{ id: 5, name: 'Mojito', removedLines: 1 }],
      bottles: [],
      menus: [],
    };
    const requests = mockItemInUse('/api/categories/:id', impact, 'In use');

    await expect(categories.delete(2)).rejects.toMatchObject({
      status: 409,
      message: 'In use',
      body: { details: impact },
    });
    await expect(categories.delete(2, { force: true })).resolves.toEqual({
      message: 'Deleted',
      deleted: true,
      impact,
    });
    expect(requests.map((url) => url.search)).toEqual(['', '?force=true']);
  });

  it('turns an error response into an ApiError carrying the server message', async () => {
    mockApiError('delete', '/api/units/:id', 409, 'Unit in use');

    await expect(units.delete(1)).rejects.toMatchObject({ status: 409, message: 'Unit in use' });
  });

  it('answers like nginx with an HTML error page and no API error message', async () => {
    mockProxyError('get', '/api/units', 504);

    const error = await units.list().catch((e: unknown) => e);

    expect(error).toMatchObject({ status: 504, body: {} });
  });

  it('rejects like a dropped connection', async () => {
    mockNetworkError('get', '/api/units');

    await expect(units.list()).rejects.toThrow(TypeError);
  });

  it('keeps a request pending', async () => {
    mockApiPending('get', '/api/units');
    const outcome = await Promise.race([
      units.list(),
      new Promise((resolve) => setTimeout(() => resolve('pending'), 20)),
    ]);

    expect(outcome).toBe('pending');
  });

  it('captures the body and URL of a request and still answers it', async () => {
    const request = captureRequest('put', '/api/units/:id');

    const updated = await units.update(4, { abbreviation: 'oz' });

    expect(await request.body).toEqual({ abbreviation: 'oz' });
    expect((await request.url).pathname).toBe('/api/units/4');
    expect(request.count()).toBe(1);
    expect(updated).toEqual({ id: 4, abbreviation: 'oz' });
  });

  it('holds a response until the test releases it', async () => {
    const release = holdApiResponse('get', '/api/units', [buildUnit({ name: 'Held' })]);
    let settled = false;
    const list = units.list().then((result) => {
      settled = true;
      return result;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).toBe(false);

    release();

    expect((await list)[0]!.name).toBe('Held');
  });

  it('makes the next fetch reject with any value, then lets the next ones through', async () => {
    rejectNextFetch('not an Error');

    await expect(units.list()).rejects.toBe('not an Error');
    expect(await units.list()).toHaveLength(2);
  });

  it('keeps the raw multipart text and passes the ZIP on to the next handler', async () => {
    const path = '/api/backup/import';
    const result = { message: 'ok', skippedFiles: 0, restartRecommended: false };
    let received: string | undefined;
    server.use(
      http.post(path, async ({ request }) => {
        received = await request.text();
        return HttpResponse.json(result);
      }),
    );
    const request = captureRequest('post', path);
    const uploads = captureUploads(path);

    const file = new File(['zip'], 'backup.zip', { type: 'application/zip' });
    expect(await backup.importBackup(file)).toEqual(result);

    const body = await request.body;
    expect(body).toContain('name="backup"');
    expect(body).toContain('Content-Type: application/zip');
    expect(body).toBe(received);
    expect(uploads()).toEqual([
      {
        field: 'backup',
        name: 'backup.zip',
        type: 'application/zip',
        bytes: Uint8Array.of(0x7a, 0x69, 0x70),
      },
    ]);
  });

  it('preserves the byte order mark in a bottle preview', async () => {
    const path = '/api/bottles/import/preview';
    const preview = {
      payload: { version: 1, categories: [], bottles: [] },
      categories: [],
      bottles: [],
      errors: [],
      warnings: [],
    };
    mockApiResponse('post', path, preview);
    const uploads = captureUploads(path);

    const file = new File(['\uFEFFname\n'], 'bottles.csv', { type: 'text/csv' });
    expect(await bottles.importPreview(file)).toEqual(preview);
    expect(uploads()).toEqual([
      {
        field: 'file',
        name: 'bottles.csv',
        type: 'text/csv',
        bytes: Uint8Array.of(0xef, 0xbb, 0xbf, 0x6e, 0x61, 0x6d, 0x65, 0x0a),
      },
    ]);
  });

  it('keeps simultaneous uploads and their replies distinct for images with the same name', async () => {
    const path = '/api/cocktails/42/image';
    const first = Uint8Array.of(0x89, 0x50, 0, 0xff, 0xfe, 0x80);
    const second = Uint8Array.of(0x89, 0x50, 0, 0xff, 0, 0x81);
    const image = { field: 'image', name: 'photo.png', type: 'image/png' };
    server.use(
      http.post(path, async ({ request }) => {
        const body = Buffer.from(await request.arrayBuffer());
        const index = [first, second].findIndex((bytes) => body.includes(bytes));
        const imagePath = `/uploads/${index}.jpg`;
        return HttpResponse.json(buildCocktail({ id: 42, imagePath }));
      }),
    );
    const request = captureRequest('post', path);
    const uploads = captureUploads(path);
    const upload = (bytes: Uint8Array<ArrayBuffer>) =>
      cocktails.uploadImage(42, new File([bytes], image.name, { type: image.type }));

    const [a, b] = await Promise.all([upload(first), upload(second)]);

    expect(request.count()).toBe(2);
    expect(await request.body).toContain('name="image"');
    const files = uploads();
    expect(files).toHaveLength(2);
    expect(files).toContainEqual({ ...image, bytes: first });
    expect(files).toContainEqual({ ...image, bytes: second });
    expect(a.imagePath).toBe('/uploads/0.jpg');
    expect(b.imagePath).toBe('/uploads/1.jpg');
  });
});

describe('rejectNextFetch', () => {
  // The two tests run in order: the first one leaves its rejection unused.
  it('can be left unused by a test that fails before its request', () => {
    rejectNextFetch('left over');
  });

  it('does not reach the next test', async () => {
    expect(await units.list()).toHaveLength(2);
  });
});

describe('fake answer building blocks', () => {
  it('reads a JSON object body, and anything else as an empty object', async () => {
    const post = (body: string) => new Request('http://localhost/api', { method: 'POST', body });

    expect(await readJsonObject(post('{"name":"Gin"}'))).toEqual({ name: 'Gin' });
    expect(await readJsonObject(post('[1, 2]'))).toEqual({});
    expect(await readJsonObject(post('null'))).toEqual({});
  });

  it('builds the error body of the real API', async () => {
    const response = errorResponse(409, 'Unit in use');

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'Unit in use' });
  });

  it('builds an answer that never comes', async () => {
    const outcome = await Promise.race([
      pendingResponse(),
      new Promise((resolve) => setTimeout(() => resolve('pending'), 20)),
    ]);

    expect(outcome).toBe('pending');
  });
});
