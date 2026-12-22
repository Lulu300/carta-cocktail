import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { quotaReport, quotaWindows, readRequests } from '../quota.mjs';
import { root } from '../stack.mjs';
import { journeyMark, quotaLog } from './quotaLog.mjs';

const EMBED = { uri: '/internal/embed-origins', request: '/menu/summer', fetch: 'navigate' };

test('only the requests that reach the API limiter count', () => {
  const { requests } = readRequests(
    [
      'nginx: a line of another log',
      quotaLog([
        { remaining: 599 },
        { uri: '/uploads/photo.webp' },
        { uri: '/index.html', request: '/menu/summer', upstream: '' },
        { uri: '/api/cocktails', status: 499, upstream: '' },
        { ...EMBED, remaining: 598 },
      ]),
    ].join('\n'),
  );
  assert.deepEqual(
    requests.map(({ path }) => path),
    ['/api/public/menus', '/api/public/embed-origins'],
  );
});

test('requests belong to the journey under way and to their sender', () => {
  const { requests } = readRequests(
    quotaLog([
      { at: 1000, uri: '/api/auth/login', method: 'POST' },
      journeyMark(1001, 'mobile', 'a guest | reads'),
      // Ends after the next mark, but arrived before it
      { at: 1005, took: 3.5, remaining: 598, fetch: 'cors' },
      journeyMark(1003, 'mobile', 'another'),
      { at: 1004, remaining: 597 },
    ]),
  );
  assert.deepEqual(
    requests.map(({ journey, source }) => [journey.title, source]),
    [
      ['before the first journey', 'api'],
      ['a guest | reads', 'browser'],
      ['another', 'api'],
    ],
  );
});

test('a window opens at the first request of a client and lasts a fixed time', () => {
  const { requests } = readRequests(
    quotaLog([
      { at: 1000, uri: '/api/auth/login', method: 'POST', remaining: 9, limit: 10, seconds: 900 },
      { at: 1000.4, remaining: 598, reset: 60 },
      { at: 1059.9, remaining: 597, reset: 1 },
      // Its header is the one of the backup limiter: placed by its arrival
      { at: 1070, uri: '/api/backup/export', remaining: 9, limit: 10, seconds: 900 },
      { at: 1070.5, remaining: 598, reset: 60 },
      { at: 1071, client: '172.18.0.9', remaining: 599 },
    ]),
  );
  const windows = quotaWindows(requests);
  assert.deepEqual(
    windows.map(({ client, used, requests: sent }) => [client, used, sent.length]),
    [
      ['172.18.0.1', 3, 3],
      ['172.18.0.1', 2, 2],
      ['172.18.0.9', 1, 1],
    ],
  );
});

test('the report shows the count of the API next to the requests sent, and what is left', () => {
  const { usage, details, refusals } = quotaReport(
    quotaLog([
      journeyMark(1000, 'chromium', 'a journey'),
      { at: 1001, uri: '/api/cocktails/12/image', method: 'POST', remaining: 590 },
      { at: 1002, uri: '/api/public/menus/summer', fetch: 'cors', remaining: 589 },
      { at: 1003, uri: '/api/public/menus/winter', fetch: 'cors', remaining: 588 },
    ]),
  );
  // The API counted more requests than the log holds: the gap must show
  assert.match(
    usage,
    /\| 600 in 60 s \| 3 \| 12 \| 588 \| 2\.0 s \| 1 \| 2 \| 2 GET, 1 POST \| 3 200 \|/,
  );
  assert.match(details, /\| chromium \| a journey \| 3 \| 1 \| 2 \|/);
  assert.match(details, /\| POST \/api\/cocktails\/:id\/image \| 1 \| 1 \| 0 \|/);
  assert.match(details, /\| GET \/api\/public\/menus\/:slug \| 2 \| 0 \| 2 \|/);
  assert.deepEqual(refusals, []);
});

test('a refusal stays visible, even one that nginx hides behind a normal page', () => {
  const { usage, refusals } = quotaReport(
    quotaLog([
      journeyMark(1000, 'mobile', 'a guest reads'),
      { at: 1001, remaining: 0 },
      { at: 1002, ...EMBED, status: 200, upstream: '429', remaining: 0 },
    ]),
  );
  assert.match(usage, /\| 1 200, 1 429 \|/);
  assert.deepEqual(refusals, ['GET /api/public/embed-origins in [mobile] a guest reads']);
});

test('the log format, the fixture and the parser agree on the fields and the address', () => {
  const format = readFileSync(join(root, 'scripts/test-stack/quota-log.conf'), 'utf8')
    .match(/'(.*)'/g)
    .map((part) => part.slice(1, -1))
    .join('');
  const sample = format.replace(/:\$(\w+)/g, ':1').replace(/"\$(\w+)"/g, '"x"');
  assert.deepEqual(Object.keys(JSON.parse(sample)), Object.keys(JSON.parse(quotaLog([{}]))));
  assert.match(sample, /^\{"quota":1,/);
  assert.match(readFileSync(join(root, 'e2e/support/test.ts'), 'utf8'), /\/e2e-journey\?/);
});
