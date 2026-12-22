// Reads the access log added by quota-log.conf: how much of the API limit each client used, in
// which window, and which journey sent the requests. Nothing here changes the limit.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LINE_START = '{"quota":1,';
/** Subrequest of nginx for each /menu/ page. The backend sees a GET of the public route. */
const EMBED_SUBREQUEST = '/internal/embed-origins';
const EMBED_ROUTE = '/api/public/embed-origins';
/**
 * A page left during that subrequest: nginx logs the page alone, still under its own address, and
 * never the subrequest, which the backend may have counted.
 */
const isLeftDuringEmbed = ({ uri, status }) => uri.startsWith('/menu/') && status === '499';
/** Before the first journey: the sign-in of a custom setup, or a hand-made request. */
const NO_JOURNEY = { project: '-', title: 'before the first journey' };
/**
 * API_RATE_WINDOW_MS of the backend. The login and backup limiters last longer: their headers
 * replace those of the API limiter, which has counted the request before them.
 */
const WINDOW_SECONDS = 60;
/** Rounding of the times nginx logs. Two windows of a client are a whole period apart. */
const TOLERANCE_SECONDS = 0.5;

const count = (items, key) => {
  const totals = {};
  for (const item of items) totals[key(item)] = (totals[key(item)] ?? 0) + 1;
  return totals;
};

function parseLines(log) {
  return log
    .split('\n')
    .filter((line) => line.startsWith(LINE_START))
    .map((line, index) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new Error(`Line ${index + 1} of the quota log is unreadable`);
      }
    });
}

/** One path for all the entities of a route: ids and menu addresses vary. */
function route(path) {
  return path
    .replace(/^(\/api\/public\/(?:share\/menu|menus)\/|\/menu\/)[^/]+/, '$1:slug')
    .replace(/\/\d+(?=\/|$)/g, '/:id');
}

/**
 * The part of the nginx log worth keeping: the API requests and the journey marks, without the
 * client addresses, the menu addresses, the ids and the usual access log next to them.
 */
export function minimalLog(log) {
  const clients = new Map();
  const kept = [];
  for (const line of parseLines(log)) {
    const uri = line.uri === EMBED_SUBREQUEST ? EMBED_ROUTE : line.uri;
    if (!line.journey && !uri.startsWith('/api/') && !isLeftDuringEmbed(line)) continue;
    if (!clients.has(line.client)) clients.set(line.client, `client ${clients.size + 1}`);
    kept.push(JSON.stringify({ ...line, uri: route(uri), client: clients.get(line.client) }));
  }
  return kept.length ? `${kept.join('\n')}\n` : '';
}

/** The place of a request in its window, or undefined when another limiter wrote the headers. */
function parseQuota({ limit: header, policy, upstream }) {
  const match = /^limit=(\d+), remaining=(\d+), reset=(\d+)$/.exec(header);
  if (!match || !policy.endsWith(`;w=${WINDOW_SECONDS}`)) return undefined;
  const [limit, remaining, reset] = match.slice(1).map(Number);
  // Past the limit, `remaining` stays at 0: a refusal has no place
  const hit = upstream.endsWith('429') ? undefined : limit - remaining;
  return { limit, reset, hit };
}

/**
 * Whether the API limiter counted a request. Its headers, or those of a limiter behind it, prove
 * that it did. An answer without any comes from before it (/api/health). Without an answer,
 * nobody knows: a page that leaves cancels requests the backend may have received (499), and
 * nginx writes 502 or 504 itself.
 */
function countedByApi({ policy, upstream }) {
  if (policy) return 'yes';
  return /(^|\D)(?!000|499|502|504)\d{3}$/.test(upstream) ? 'no' : 'unknown';
}

/**
 * The requests that count, or may count, in the API limit, oldest first, each with its journey.
 * nginx logs a request when it ends, whereas the limiter counts it on arrival.
 */
export function readRequests(log) {
  const lines = parseLines(log)
    .map((line) => ({ ...line, arrival: line.at - line.took }))
    .sort((a, b) => a.arrival - b.arrival);

  const requests = [];
  const journeys = [];
  let journey = NO_JOURNEY;
  for (const line of lines) {
    if (line.journey) {
      const mark = new URLSearchParams(line.journey);
      journey = { id: mark.get('id'), project: mark.get('project'), title: mark.get('title') };
      journeys.push(journey);
      continue;
    }
    const path = line.uri === EMBED_SUBREQUEST || isLeftDuringEmbed(line) ? EMBED_ROUTE : line.uri;
    const counted = countedByApi(line);
    if (!path.startsWith('/api/') || counted === 'no') continue;
    requests.push({
      client: line.client,
      arrival: line.arrival,
      at: line.at,
      method: line.method,
      path: route(path),
      // The parent of a refused subrequest still answers 200: keep the backend's own answer
      status: counted === 'yes' ? line.upstream.split(', ').at(-1) : 'no answer',
      answered: counted === 'yes',
      forwarded: /[1-9]/.test(line.forwarded),
      source: line.fetch ? 'browser' : 'api',
      quota: parseQuota(line),
      journey,
    });
  }
  return { requests, journeys };
}

/** Places of the window the log accounts for, and those it does not. */
function places({ requests, limit }) {
  const placed = requests.filter(({ quota }) => quota);
  const hits = placed.flatMap(({ quota }) => quota.hit ?? []);
  const used = placed.length > hits.length ? limit : Math.max(0, ...hits);
  const distinct = new Set(hits).size;
  return { used, missing: used - distinct, repeated: hits.length - distinct };
}

/**
 * The windows of each client. The backend opens one at the first request of a client, for a
 * fixed time, then another at the first request after its end. `reset` gives the end of the
 * window that counted a request, whatever the order of the answers. Only a request without that
 * header is placed by its time.
 */
export function quotaWindows(requests) {
  const windows = [];
  const problems = [];
  const unplaced = [];
  for (const [client, sent] of Map.groupBy(requests, (request) => request.client)) {
    const own = [];
    // The quickest first: their end is the most precise
    const withHeader = sent
      .filter(({ quota }) => quota)
      .sort((a, b) => a.at - a.arrival - (b.at - b.arrival));
    for (const request of withHeader) {
      // `reset` is rounded up to a second, at some point between the arrival and the answer
      const first = request.arrival + request.quota.reset - 1;
      const last = request.at + request.quota.reset;
      const matches = own.filter(
        (window) =>
          first <= window.last + TOLERANCE_SECONDS && window.first - TOLERANCE_SECONDS <= last,
      );
      if (matches.length > 1) {
        problems.push(`${request.method} ${request.path} fits several windows of ${client}`);
        continue;
      }
      let [window] = matches;
      if (!window) {
        window = { client, limit: request.quota.limit, first, last, requests: [] };
        own.push(window);
      }
      window.first = Math.max(window.first, first);
      window.last = Math.min(window.last, last);
      window.requests.push(request);
    }
    own.sort((a, b) => a.last - b.last);
    for (const [index, window] of own.entries()) {
      const next = own[index + 1];
      if (next && next.last + TOLERANCE_SECONDS < window.first + WINDOW_SECONDS) {
        problems.push(`Two windows of ${client} overlap: did the backend restart?`);
      }
    }

    for (const request of sent.filter(({ quota }) => !quota)) {
      const open = own.filter(
        ({ first, last }) =>
          request.arrival <= last + TOLERANCE_SECONDS &&
          request.at >= first - WINDOW_SECONDS - TOLERANCE_SECONDS,
      );
      // At a boundary, the window that lacks a place comes first
      const lacking = (window) =>
        places(window).missing - window.requests.filter(({ quota }) => !quota).length;
      const [window] = open.sort((a, b) => lacking(b) - lacking(a) || b.last - a.last);
      if (window) window.requests.push(request);
      else unplaced.push(request);
    }

    for (const window of own) {
      window.requests.sort((a, b) => a.arrival - b.arrival);
      const { used, missing, repeated } = places(window);
      window.used = used;
      const lastAnswer = Math.max(...window.requests.filter((r) => r.quota).map(({ at }) => at));
      const fillers = window.requests.filter((r) => !r.quota && r.arrival <= lastAnswer);
      if (missing > fillers.length) {
        problems.push(
          `The API counted ${used} requests of ${client} in a window, ${missing - fillers.length} of them missing from the log`,
        );
      }
      if (repeated) {
        problems.push(`${repeated} requests of ${client} repeat a place already counted`);
      }
    }
    windows.push(...own);
  }
  return { windows, problems, unplaced };
}

/** The most requests of one client in any 60 s, wherever the backend opens its windows. */
export function slidingPeak(requests) {
  let peak = 0;
  for (const sent of Map.groupBy(requests, ({ client }) => client).values()) {
    let first = 0;
    for (const [index, { arrival }] of sent.entries()) {
      while (arrival - sent[first].arrival >= WINDOW_SECONDS) first += 1;
      peak = Math.max(peak, index - first + 1);
    }
  }
  return peak;
}

/** Each journey Playwright ran has one mark, in the log and nowhere else. */
function markProblems(marks, ran) {
  const problems = [];
  const seen = count(marks, ({ id }) => id);
  for (const { id, project, title } of marks) {
    if (seen[id] > 1) problems.push(`[${project}] ${title} is marked ${seen[id]} times`);
    if (ran && !ran.some((journey) => journey.id === id)) {
      problems.push(`[${project}] ${title} is marked, but Playwright did not run it`);
    }
  }
  for (const { id, project, title, status } of ran ?? []) {
    // A journey can fail before its mark, and fails the run by itself
    if (status === 'passed' && !seen[id]) problems.push(`[${project}] ${title} has no mark`);
  }
  return [...new Set(problems)];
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

/**
 * The usage of each window, then the requests of each journey and route, as Markdown. `ran`
 * lists the journeys of Playwright's reporter (e2e/support/journeys.ts). `refusals` and
 * `problems` must fail the run: the second ones tell that the measure cannot be trusted.
 */
export function quotaReport(log, ran) {
  const { requests, journeys } = readRequests(log);
  const { windows, problems, unplaced } = quotaWindows(requests);
  if (!windows.length) throw new Error('The quota log holds no API request');
  const unanswered = requests.filter(({ answered }) => !answered);

  const usage = table(
    [
      'Window',
      'Client',
      'Limit',
      'Answered',
      'No answer',
      'Counted by the API',
      'Left at worst',
      'Span',
      'API client',
      'Browser',
      'Methods',
      'Statuses',
    ],
    windows.map(({ client, limit, used, requests: sent }, index) => {
      const answered = sent.filter((request) => request.answered).length;
      return [
        index + 1,
        client,
        limit,
        answered,
        sent.length - answered,
        used,
        limit - Math.max(used, sent.length),
        `${(sent.at(-1).arrival - sent[0].arrival).toFixed(1)} s`,
        ...bySource(sent).slice(1),
        list(count(sent, ({ method }) => method)),
        list(count(sent, ({ status }) => status)),
      ];
    }),
  );
  usage.push(
    `Most requests of a client in any ${WINDOW_SECONDS} s: ${slidingPeak(requests)}. Journeys marked: ${journeys.length}.`,
  );
  if (unanswered.length) {
    usage.push(
      `${unanswered.length} requests got no answer, ${unanswered.filter(({ forwarded }) => forwarded).length} of them after nginx forwarded bytes. The API may have counted them.`,
    );
  }
  if (unplaced.length) {
    usage.push(`${unplaced.length} requests fall outside every window known from the API headers.`);
  }
  const groups = [NO_JOURNEY, ...journeys]
    .map((journey) => ({
      ...journey,
      sent: requests.filter((request) => request.journey === journey),
    }))
    .filter(({ id, sent }) => id || sent.length);
  const details = [
    ...table(
      ['Project', 'Journeys', 'Requests', 'API client', 'Browser'],
      [...Map.groupBy(groups, ({ project }) => project)].map(([project, group]) => [
        project,
        group.length,
        ...bySource(group.flatMap(({ sent }) => sent)),
      ]),
    ),
    ...table(
      ['Project', 'Journey', 'Requests', 'API client', 'Browser'],
      groups.map(({ project, title, sent }) => [project, title, ...bySource(sent)]),
    ),
    ...table(
      ['Route', 'Requests', 'API client', 'Browser'],
      [...Map.groupBy(requests, ({ method, path }) => `${method} ${path}`)]
        .sort(([, a], [, b]) => b.length - a.length)
        .map(([name, sent]) => [name, ...bySource(sent)]),
    ),
  ];
  return {
    usage: usage.join('\n'),
    details: details.join('\n'),
    refusals: requests
      .filter(({ status }) => status === '429')
      .map(
        ({ method, path, journey }) => `${method} ${path} in [${journey.project}] ${journey.title}`,
      ),
    problems: [...problems, ...markProblems(journeys, ran)],
  };
}

/** Throws when the run went over a limit, or when its measure does not hold together. */
export function assertWithinQuota({ refusals, problems }) {
  const messages = [];
  if (refusals.length) {
    messages.push(`HTTP 429 for ${refusals.length} requests over a limit:`, ...refusals);
  }
  if (problems.length) messages.push('The quota measure is not reliable:', ...problems);
  if (messages.length) throw new Error(messages.join('\n'));
}

if (import.meta.main) {
  const [directory] = process.argv.slice(2);
  const journeys = join(directory, 'journeys.json');
  const report = quotaReport(
    readFileSync(join(directory, 'quota.log'), 'utf8'),
    existsSync(journeys) ? JSON.parse(readFileSync(journeys, 'utf8')) : undefined,
  );
  console.log(`${report.usage}\n\n${report.details}`);
  try {
    assertWithinQuota(report);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
