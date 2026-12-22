import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  assertWithinQuota,
  minimalLog,
  quotaReport,
  quotaWindows,
  readRequests,
  slidingPeak,
} from '../quota.mjs';
import { root } from '../stack.mjs';
import { CANCELLED, OWN_LIMITER, journeyMark, quotaLog } from './quotaLog.mjs';

const EMBED = { uri: '/internal/embed-origins', fetch: 'navigate' };
const JOURNEY = { id: 'a1', project: 'mobile', title: 'a guest | reads' };

const windowsOf = (lines) => quotaWindows(readRequests(quotaLog(lines)).requests);
const summary = ({ windows }) =>
  windows.map(({ client, used, requests }) => [client, used, requests.length]);

test('only the requests that reach the API limiter count', () => {
  const { requests } = readRequests(
    [
      '172.18.0.1 - - "GET /api/public/menus HTTP/1.1" 200',
      quotaLog([
        { hit: 1 },
        { uri: '/uploads/photo.webp' },
        { uri: '/index.html', upstream: '', forwarded: '' },
        // Answered before the limiter, hence without its headers
        { uri: '/api/health' },
        { ...EMBED, hit: 2 },
        { uri: '/api/auth/login', ...OWN_LIMITER },
      ]),
    ].join('\n'),
  );
  assert.deepEqual(
    requests.map(({ path }) => path),
    ['/api/public/menus', '/api/public/embed-origins', '/api/auth/login'],
  );
});

test('a request without an answer may count, and is never taken for one that does not', () => {
  const report = quotaReport(
    quotaLog([
      { hit: 1 },
      CANCELLED,
      { ...CANCELLED, upstream: '-', forwarded: '0' },
      { status: '000', upstream: '', forwarded: '' },
      { status: '504', upstream: '504' },
    ]),
  );
  assert.match(report.usage, /\| 600 \| 1 \| 4 \| 1 \| 595 \|/);
  assert.match(report.usage, /4 requests got no answer, 2 of them after nginx forwarded bytes/);
  assert.deepEqual(report.problems, []);
  // An answer cut short still carries the headers: the API did count it
  const [cut] = readRequests(quotaLog([{ hit: 1, status: '499' }])).requests;
  assert.equal(cut.answered, true);
});

test('a page left during its subrequest, which nginx never logs, may count too', () => {
  // As nginx logged it: the page under its own address, whereas a served page is /index.html
  const left = { uri: '/menu/summer', status: '499', upstream: '', forwarded: '' };
  const served = { uri: '/index.html', status: '499', upstream: '', forwarded: '' };
  const log = quotaLog([{ hit: 1 }, left, served, { hit: 3 }]);
  for (const text of [log, minimalLog(log)]) {
    const { usage, details, problems } = quotaReport(text);
    assert.match(usage, /\| 600 \| 2 \| 1 \| 3 \| 597 \|/);
    assert.match(details, /\| GET \/api\/public\/embed-origins \| 1 \|/);
    assert.deepEqual(problems, []);
  }
  assert.doesNotMatch(minimalLog(log), /summer/);
});

test('a line lost by the log fails the measure', () => {
  const lost = quotaReport(quotaLog([{ hit: 1 }, { hit: 2 }, { hit: 4 }]));
  assert.match(lost.problems.join(), /counted 4 requests of .* 1 of them missing from the log/);
  assert.throws(() => assertWithinQuota(lost), /The quota measure is not reliable/);

  // A cancelled request or another limiter's headers explain a gap, unless they came after it
  for (const line of [CANCELLED, { uri: '/api/auth/login', ...OWN_LIMITER }]) {
    assert.deepEqual(windowsOf([{ hit: 1 }, line, { hit: 3 }]).problems, []);
    assert.equal(windowsOf([{ hit: 1 }, { hit: 3 }, { at: 1001, ...line }]).problems.length, 1);
  }
});

test('the log may hold more requests than the last count of the API', () => {
  const { windows, problems } = windowsOf([
    { hit: 1 },
    { at: 1001, uri: '/api/backup/export', ...OWN_LIMITER },
    { at: 1002, ...CANCELLED },
  ]);
  assert.deepEqual([windows[0].used, windows[0].requests.length], [1, 3]);
  assert.deepEqual(problems, []);
});

test('a place counted twice fails the measure: two clients, or two backends', () => {
  assert.match(
    windowsOf([{ hit: 1 }, { hit: 2 }, { hit: 2 }]).problems.join(),
    /1 requests .* repeat/,
  );
  // The backend restarted: its new window starts before the end of the first one
  assert.match(
    windowsOf([{ hit: 1 }, { at: 1020, opened: 1020, hit: 1 }]).problems.join(),
    /overlap/,
  );
});

test('a window opens at the first request of a client and lasts a fixed time', () => {
  const windows = windowsOf([
    { at: 1000, uri: '/api/auth/login', method: 'POST', ...OWN_LIMITER },
    { at: 1000.4, hit: 2 },
    { at: 1059.9, hit: 3 },
    { at: 1070, uri: '/api/backup/export', ...OWN_LIMITER },
    { at: 1070.5, opened: 1070, hit: 2 },
    { at: 1071, opened: 1071, client: '172.18.0.9', hit: 1 },
  ]);
  assert.deepEqual(summary(windows), [
    ['172.18.0.1', 3, 3],
    ['172.18.0.1', 2, 2],
    ['172.18.0.9', 1, 1],
  ]);
  assert.deepEqual(windows.problems, []);
});

test('the headers place a request, whatever the order of the answers at a boundary', () => {
  const windows = windowsOf([
    { at: 1000, hit: 1 },
    // The second window opens at 1060.1. A slow request of the first one arrived before it and
    // ends after it, and one that arrived first of the two was counted last.
    { at: 1062, took: 2.1, hit: 2 },
    { at: 1060.4, took: 0.3, opened: 1060.1, hit: 2 },
    { at: 1060.2, took: 0.1, opened: 1060.1, hit: 1 },
    { at: 1060.3, opened: 1060.1, hit: 3 },
  ]);
  assert.deepEqual(summary(windows), [
    ['172.18.0.1', 2, 2],
    ['172.18.0.1', 3, 3],
  ]);
  assert.deepEqual(windows.problems, []);
});

test('at a boundary, a request without the header fills the window that lacks one', () => {
  const lines = (first, second) => [
    { at: 1000, hit: 1 },
    { at: 1059.9, hit: first },
    { at: 1060.2, took: 0.3, uri: '/api/auth/login', ...OWN_LIMITER },
    { at: 1060.4, opened: 1060.1, hit: second },
  ];
  assert.deepEqual(summary(windowsOf(lines(3, 1))), [
    ['172.18.0.1', 3, 3],
    ['172.18.0.1', 1, 1],
  ]);
  assert.deepEqual(summary(windowsOf(lines(2, 2))), [
    ['172.18.0.1', 2, 2],
    ['172.18.0.1', 2, 2],
  ]);
});

test('a request too slow to be placed fails the measure', () => {
  const { problems } = windowsOf([
    { at: 1000, hit: 1 },
    { at: 1061, opened: 1061, hit: 1 },
    { at: 1062, took: 61.5, hit: 2 },
  ]);
  assert.match(problems.join(), /fits several windows/);
});

test('a refusal stays visible, even one that nginx hides behind a normal page', () => {
  const report = quotaReport(
    quotaLog([
      journeyMark(1000, JOURNEY),
      { at: 1001, hit: 1, limit: 1 },
      { at: 1002, ...EMBED, status: '200', upstream: '429', hit: 2, limit: 1 },
    ]),
  );
  assert.match(report.usage, /\| 1 200, 1 429 \|/);
  assert.match(report.usage, /\| 1 \| 2 \| 0 \| 1 \| -1 \|/);
  assert.deepEqual(report.refusals, ['GET /api/public/embed-origins in [mobile] a guest | reads']);
  assert.deepEqual(report.problems, []);
  assert.throws(() => assertWithinQuota(report), /HTTP 429 for 1 requests/);
});

test('the peak slides over the windows of the API', () => {
  assert.equal(slidingPeak([]), 0);
  // Two requests in the first window, then three: the one at 1059 meets two of the second window
  const { requests } = readRequests(
    quotaLog([
      { at: 1000, hit: 1 },
      { at: 1059, hit: 2 },
      { at: 1061, opened: 1061, hit: 1 },
      { at: 1062, opened: 1061, hit: 2 },
      { at: 1119, opened: 1061, hit: 3 },
    ]),
  );
  assert.equal(slidingPeak(requests), 3);
});

test('requests belong to the journey under way and to their sender', () => {
  const { requests } = readRequests(
    quotaLog([
      { at: 1000, uri: '/api/auth/login', method: 'POST', ...OWN_LIMITER },
      journeyMark(1001, JOURNEY),
      // Ends after the next mark, but arrived before it
      { at: 1005, took: 3.5, hit: 2, fetch: 'cors' },
      journeyMark(1003, { ...JOURNEY, id: 'b2', title: 'another' }),
      { at: 1004, hit: 3 },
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

test('each journey Playwright ran has exactly one mark', () => {
  const ran = [{ ...JOURNEY, status: 'passed' }];
  const problems = (marks, journeys = ran) =>
    quotaReport(quotaLog([{ hit: 1 }, ...marks.map((mark) => journeyMark(1000, mark))]), journeys)
      .problems;
  assert.deepEqual(problems([JOURNEY]), []);
  assert.deepEqual(problems([]), ['[mobile] a guest | reads has no mark']);
  assert.deepEqual(problems([JOURNEY, JOURNEY]), ['[mobile] a guest | reads is marked 2 times']);
  assert.match(problems([JOURNEY, { ...JOURNEY, id: 'b2' }]).join(), /did not run it/);
  // It failed before its mark, and fails the run by itself
  assert.deepEqual(problems([], [{ ...JOURNEY, status: 'failed' }]), []);
});

test('the report counts by window, journey and route', () => {
  const { usage, details, problems } = quotaReport(
    quotaLog([
      journeyMark(1000, JOURNEY),
      { at: 1001, uri: '/api/cocktails/12/image', method: 'POST', hit: 1 },
      { at: 1002, uri: '/api/public/menus/summer', fetch: 'cors', hit: 2 },
      { at: 1003, uri: '/api/public/menus/winter', fetch: 'cors', hit: 3 },
    ]),
  );
  assert.deepEqual(problems, []);
  assert.match(
    usage,
    /\| 600 \| 3 \| 0 \| 3 \| 597 \| 2\.0 s \| 1 \| 2 \| 2 GET, 1 POST \| 3 200 \|/,
  );
  assert.match(details, /\| mobile \| a guest \\\| reads \| 3 \| 1 \| 2 \|/);
  assert.match(details, /\| POST \/api\/cocktails\/:id\/image \| 1 \| 1 \| 0 \|/);
  assert.match(details, /\| GET \/api\/public\/menus\/:slug \| 2 \| 0 \| 2 \|/);
});

test('the archived log gives the same report without addresses, ids or other lines', () => {
  const log = [
    '172.18.0.1 - - "GET /menu/summer?table=4 HTTP/1.1" 200 "Mozilla/5.0"',
    quotaLog([
      journeyMark(1000, JOURNEY),
      { at: 1001, uri: '/api/public/menus/summer', hit: 1 },
      { at: 1002, ...EMBED, hit: 2 },
      { at: 1003, uri: '/uploads/photo.webp' },
      { at: 1004, uri: '/api/cocktails/12', client: '10.0.0.7, 172.18.0.1', opened: 1004, hit: 1 },
      { at: 1005, uri: '/api/cocktails/12', ...CANCELLED },
    ]),
  ].join('\n');
  const kept = minimalLog(log);
  assert.equal(kept.trim().split('\n').length, 5);
  assert.doesNotMatch(kept, /172\.|10\.0|summer|photo|Mozilla|cocktails\/12/);
  assert.equal(minimalLog(kept), kept);
  const names = (text) =>
    text.replaceAll('10.0.0.7, 172.18.0.1', 'client 2').replaceAll('172.18.0.1', 'client 1');
  const [archived, original] = [quotaReport(kept), quotaReport(log)];
  assert.equal(archived.usage, names(original.usage));
  assert.equal(archived.details, original.details);
});

test('a line cut short is an error, not a request less', () => {
  const log = `${quotaLog([{ hit: 1 }])}\n{"quota":1,"at":10`;
  assert.throws(() => minimalLog(log), /Line 2 of the quota log is unreadable/);
});

test('the log format, the fixture and the backend agree with the parser', () => {
  const format = readFileSync(join(root, 'scripts/test-stack/quota-log.conf'), 'utf8')
    .match(/^ +'(.*)'/gm)
    .map((part) => part.trim().replace(/^'|';?$/g, ''))
    .join('');
  // An unfinished request logs 000 and empty values
  const line = format
    .replace('$msec', '1000.123')
    .replace('$request_time', '0.000')
    .replace('$status', '000')
    .replace(/\$\w+/g, '');
  assert.deepEqual(Object.keys(JSON.parse(line)), Object.keys(JSON.parse(quotaLog([{}]))));
  assert.equal(JSON.parse(line).status, '000');
  assert.match(readFileSync(join(root, 'e2e/support/test.ts'), 'utf8'), /\/e2e-journey\?/);
  assert.match(
    readFileSync(join(root, 'backend/src/app.ts'), 'utf8'),
    /const API_RATE_WINDOW_MS = 60_000;/,
  );
});
