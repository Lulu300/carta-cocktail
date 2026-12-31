import { Buffer } from 'node:buffer';
import { MIMEType } from 'node:util';
import { onTestFinished, vi } from 'vitest';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import type { DeletionImpact } from '../../types';
import { errorResponse, pendingResponse, rateLimitedResponse } from './responses';
import { server } from './server';

export { errorResponse, pendingResponse, rateLimitedResponse, readJsonObject } from './responses';

/** HTTP methods of `services/api.ts`, as named by MSW's `http` helpers. */
export type ApiMethod = 'get' | 'post' | 'put' | 'delete';

/** Makes the backend answer `body` (status 200 by default) to every `method path` request of the test. */
export function mockApiResponse(
  method: ApiMethod,
  path: string,
  body: JsonBodyType,
  status = 200,
): void {
  server.use(http[method](path, () => HttpResponse.json(body, { status })));
}

/** Makes the backend reject `method path` with `status` and the `{ error }` body the real API sends. */
export function mockApiError(
  method: ApiMethod,
  path: string,
  status: number,
  message: string,
): void {
  server.use(http[method](path, () => errorResponse(status, message)));
}

/**
 * Makes `method path` fail like the backend's `validate()` middleware: a 400 whose `details`
 * lists the refused inputs, e.g. `{ path: 'body.name', code: 'too_small' }`.
 */
export function mockValidationError(
  method: ApiMethod,
  path: string,
  issues: { path: string; code: string }[],
): void {
  const details = issues.map((issue) => ({
    ...issue,
    message: 'English message of zod, never shown',
  }));
  server.use(
    http[method](path, () =>
      HttpResponse.json({ error: 'Validation error', details }, { status: 400 }),
    ),
  );
}

/** Makes `method path` answer like the backend's rate limiter: a 429 that asks to wait `retryAfterSeconds`. */
export function mockRateLimited(method: ApiMethod, path: string, retryAfterSeconds: number): void {
  server.use(http[method](path, () => rateLimitedResponse(retryAfterSeconds)));
}

/**
 * Makes `method path` answer like nginx in front of the backend: an HTML error page, not the
 * API's JSON. nginx sends a 502 while the backend is down and a 504 when it does not answer in time.
 */
export function mockProxyError(method: ApiMethod, path: string, status: number): void {
  server.use(
    http[method](path, () =>
      HttpResponse.html(`<html><body><h1>${status}</h1></body></html>`, { status }),
    ),
  );
}

/** Makes `method path` hang: the page stays in its loading state for the whole test. */
export function mockApiPending(method: ApiMethod, path: string): void {
  server.use(http[method](path, pendingResponse));
}

/**
 * Makes `method path` answer `body` (status 200 by default) only once the returned
 * function is called, to check what the page shows while the request is in flight.
 */
export function holdApiResponse(
  method: ApiMethod,
  path: string,
  body: JsonBodyType,
  status = 200,
): () => void {
  let release: () => void = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http[method](path, async () => {
      await released;
      return HttpResponse.json(body, { status });
    }),
  );
  return release;
}

/**
 * Makes DELETE `path` answer like the backend for an item in use: a 409 that
 * lists `impact`, unless the request asks `?force=true`, which deletes and
 * answers with the same impact. Returns the URLs received, in order.
 */
export function mockItemInUse(
  path: string,
  impact: DeletionImpact,
  message = 'This item is used by cocktails',
): URL[] {
  const urls: URL[] = [];
  server.use(
    http.delete(path, ({ request }) => {
      const url = new URL(request.url);
      urls.push(url);
      if (url.searchParams.get('force') !== 'true') {
        return HttpResponse.json({ error: message, details: impact }, { status: 409 });
      }
      return HttpResponse.json({ message: 'Deleted', deleted: true, impact });
    }),
  );
  return urls;
}

/** Makes `method path` fail like a dropped connection (fetch rejects, no HTTP status). */
export function mockNetworkError(method: ApiMethod, path: string): void {
  server.use(http[method](path, () => HttpResponse.error()));
}

/**
 * Makes the next `fetch` reject with `reason`, which need not be an Error. No HTTP
 * answer can do that: it covers the code that guards against a non-Error throw.
 * The stub ends with the test, so a rejection left unused cannot reach the next test.
 */
export function rejectNextFetch(reason: unknown): void {
  const spy = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(reason);
  onTestFinished(() => spy.mockRestore());
}

async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  // Keep the text contract for existing callers. Use captureUploads for binary comparisons.
  if (request.headers.get('Content-Type')?.startsWith('multipart/form-data')) return text;
  return text ? JSON.parse(text) : null;
}

export interface CapturedRequest {
  /**
   * Body of the first matching request: parsed JSON, the raw multipart text for a
   * file upload, `null` without a body.
   */
  body: Promise<unknown>;
  /** Number of matching requests received so far. */
  count: () => number;
  /** Full URL of the first matching request, to check its query string. */
  url: Promise<URL>;
}

/**
 * Records the requests sent to `method path` while letting the default handler
 * (or one added earlier with `server.use`) answer them. Call it after the
 * overrides of the same endpoint: MSW tries the handler added last first.
 */
export function captureRequest(method: ApiMethod, path: string): CapturedRequest {
  let received = 0;
  let resolveBody: (body: unknown) => void = () => {};
  let resolveUrl: (url: URL) => void = () => {};
  const body = new Promise<unknown>((resolve) => {
    resolveBody = resolve;
  });
  const url = new Promise<URL>((resolve) => {
    resolveUrl = resolve;
  });

  server.use(
    http[method](path, async ({ request }) => {
      received += 1;
      if (received === 1) {
        resolveUrl(new URL(request.url));
        resolveBody(await readBody(request.clone()));
      }
      // No response: MSW falls through to the next handler for this request.
      return undefined;
    }),
  );

  return { body, count: () => received, url };
}

interface RawUpload {
  body: Buffer;
  contentType: string;
}

/** Call after captureRequest so the clone is read before any text decoding. */
export function captureUploads(path: string) {
  const uploads: RawUpload[] = [];
  server.use(
    http.post(path, async ({ request }) => {
      const body = Buffer.from(await request.clone().arrayBuffer());
      uploads.push({ body, contentType: request.headers.get('content-type') ?? '' });
      return undefined;
    }),
  );
  return () => uploads.map(readSingleUpload);
}

// Node's formData() rejects files under jsdom. Our three endpoints send exactly one
// file, so strip the outer framing and decode only the headers, even for a CSV.
function readSingleUpload({ body, contentType }: RawUpload) {
  const mime = new MIMEType(contentType);
  const boundary = mime.params.get('boundary');
  const split = body.indexOf('\r\n\r\n');
  if (mime.essence !== 'multipart/form-data' || !boundary || split < 0) {
    throw new Error('Expected multipart form data');
  }
  const end = Buffer.from(`\r\n--${boundary}--\r\n`);
  const headers = body.subarray(0, split).toString();
  const disposition =
    /Content-Disposition: form-data; name="([^"]+)"; filename="([^"]+)"\r\nContent-Type: (.+)$/i.exec(
      headers,
    );
  if (
    !disposition ||
    !headers.startsWith(`--${boundary}\r\n`) ||
    !body.subarray(-end.length).equals(end)
  ) {
    throw new Error('Expected a single multipart file');
  }
  const [, field, name, type] = disposition;
  return { field, name, type, bytes: new Uint8Array(body.subarray(split + 4, -end.length)) };
}
