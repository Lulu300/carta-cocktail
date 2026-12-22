// Reads the access log added by quota-log.conf: how much of the API limit each client used, in
// which window, and which journey sent the requests. Nothing here changes the limit.
import { readFileSync } from 'node:fs';

/** Address the auto fixture of e2e/support/test.ts requests before each journey. */
const JOURNEY_PATH = '/e2e-journey';
/** Subrequest of nginx for each /menu/ page. The backend sees a GET of the public route. */
const EMBED_SUBREQUEST = '/internal/embed-origins';
const EMBED_ROUTE = '/api/public/embed-origins';
/** Before the first journey: the sign-in of a custom setup, or a hand-made request. */
const NO_JOURNEY = { project: '-', title: 'before the first journey' };
/** These routes have a limiter of their own, whose headers replace those of the API limiter. */
const OWN_LIMITER = /^\/api\/(auth\/login|backup)(\/|$)/;

const count = (items, key) => {
  const totals = {};
  for (const item of items) totals[key(item)] = (totals[key(item)] ?? 0) + 1;
  return totals;
};

/** The numbers of a `RateLimit` header (draft 7), or undefined without one. */
function parseLimit(header, policy) {
  const match = /^limit=(\d+), remaining=(\d+), reset=(\d+)$/.exec(header);
  if (!match) return undefined;
  const [limit, remaining, reset] = match.slice(1).map(Number);
  return { limit, remaining, reset, seconds: Number(/;w=(\d+)$/.exec(policy)?.[1]) };
}

/** One path for all the entities of a route: ids, menu addresses and photo names vary. */
function route(path) {
  return path
    .replace(/^(\/api\/public\/(?:share\/menu|menus)\/)[^/]+/, '$1:slug')
    .replace(/\/\d+(?=\/|$)/g, '/:id');
}

/**
 * The requests that count in the API limit, oldest first, each with its journey. The log is
 * written at the end of a request, whereas the limiter counts it on arrival.
 */
export function readRequests(log) {
  const lines = log
    .split('\n')
    .filter((line) => line.startsWith('{"quota":1,'))
    .map((line) => JSON.parse(line))
    .map((line) => ({ ...line, arrival: line.at - line.took }))
    .sort((a, b) => a.arrival - b.arrival);

  const requests = [];
  const journeys = [];
  let journey = NO_JOURNEY;
  for (const line of lines) {
    if (line.uri !== EMBED_SUBREQUEST && line.request.startsWith(`${JOURNEY_PATH}?`)) {
      const { searchParams } = new URL(line.request, 'http://stack');
      journey = { project: searchParams.get('project'), title: searchParams.get('title') };
      journeys.push(journey);
      continue;
    }
    const path = line.uri === EMBED_SUBREQUEST ? EMBED_ROUTE : line.uri;
    // Without an upstream answer, nginx refused or failed the request before the limiter
    if (!path.startsWith('/api/') || !/\d/.test(line.upstream)) continue;
    requests.push({
      client: line.client,
      arrival: line.arrival,
      method: line.method,
      path,
      // The parent of a refused subrequest still answers 200: keep the backend's own answer
      status: Number(line.upstream.split(', ').at(-1)),
      source: line.fetch ? 'browser' : 'api',
      quota: OWN_LIMITER.test(path) ? undefined : parseLimit(line.limit, line.policy),
      journey,
    });
  }
  return { requests, journeys };
}

/**
 * The windows of each client. The backend opens one at the first request of a client, for a
 * fixed time, then another at the first request after its end: `reset` tells which one counted
 * a request.
 */
export function quotaWindows(requests) {
  const windows = [];
  for (const [client, sent] of Map.groupBy(requests, (request) => request.client)) {
    const own = [];
    for (const { arrival, quota } of sent) {
      if (!quota) continue;
      const end = arrival + quota.reset;
      let window = own.at(-1);
      // `reset` is rounded up to a second: two windows are a whole period apart
      if (!window || end - window.end > quota.seconds / 2) {
        window = { client, limit: quota.limit, seconds: quota.seconds, end, used: 0, requests: [] };
        own.push(window);
      }
      window.end = Math.min(window.end, end);
      window.used = Math.max(window.used, quota.limit - quota.remaining);
    }
    // Requests without the API header belong to the window open when they arrived
    for (const request of sent) {
      const window = own.find(({ end }) => request.arrival < end) ?? own.at(-1);
      window?.requests.push(request);
    }
    windows.push(...own);
  }
  return windows;
}

const row = (cells) =>
  `| ${cells.map((cell) => String(cell).replaceAll('|', '\\|')).join(' | ')} |`;
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row), ''];
const list = (totals) =>
  Object.entries(totals)
    .sort()
    .map(([key, total]) => `${total} ${key}`)
    .join(', ');
const bySource = (requests) => {
  const { api = 0, browser = 0 } = count(requests, ({ source }) => source);
  return [requests.length, api, browser];
};

/** The usage of each window, then the requests of each journey and route, as Markdown. */
export function quotaReport(log) {
  const { requests, journeys } = readRequests(log);
  const windows = quotaWindows(requests);
  if (!windows.length) throw new Error('The quota log holds no API request');
  const refused = requests.filter(({ status }) => status === 429);

  const usage = table(
    [
      'Window',
      'Client',
      'Limit',
      'Sent',
      'Counted by the API',
      'Left',
      'Span',
      'API client',
      'Browser',
      'Methods',
      'Statuses',
    ],
    windows.map(({ client, limit, seconds, used, requests: sent }, index) => [
      index + 1,
      client,
      `${limit} in ${seconds} s`,
      sent.length,
      used,
      limit - Math.max(used, sent.length),
      `${(sent.at(-1).arrival - sent[0].arrival).toFixed(1)} s`,
      ...bySource(sent).slice(1),
      list(count(sent, ({ method }) => method)),
      list(count(sent, ({ status }) => status)),
    ]),
  );
  const ran = [NO_JOURNEY, ...journeys]
    .map((journey) => ({
      ...journey,
      sent: requests.filter((request) => request.journey === journey),
    }))
    .filter(({ sent }) => sent.length);
  const details = [
    ...table(
      ['Project', 'Journeys', 'Requests', 'API client', 'Browser'],
      [...Map.groupBy(ran, ({ project }) => project)].map(([project, group]) => [
        project,
        group.length,
        ...bySource(group.flatMap(({ sent }) => sent)),
      ]),
    ),
    ...table(
      ['Project', 'Journey', 'Requests', 'API client', 'Browser'],
      ran.map(({ project, title, sent }) => [project, title, ...bySource(sent)]),
    ),
    ...table(
      ['Route', 'Requests', 'API client', 'Browser'],
      [...Map.groupBy(requests, ({ method, path }) => `${method} ${route(path)}`)]
        .sort(([, a], [, b]) => b.length - a.length)
        .map(([name, sent]) => [name, ...bySource(sent)]),
    ),
  ];
  return {
    usage: usage.join('\n'),
    details: details.join('\n'),
    refusals: refused.map(
      ({ method, path, journey }) => `${method} ${path} in [${journey.project}] ${journey.title}`,
    ),
  };
}

if (import.meta.main) {
  const { usage, details, refusals } = quotaReport(readFileSync(process.argv[2], 'utf8'));
  console.log([usage, details, ...refusals.map((line) => `429: ${line}`)].join('\n'));
}
