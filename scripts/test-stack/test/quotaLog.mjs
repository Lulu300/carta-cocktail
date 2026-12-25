/**
 * The log lines nginx writes with quota-log.conf, from the fields a test cares about. `hit` is
 * the place the limiter gave the request on arrival, in the window `opened` at that time.
 */
export function quotaLog(requests) {
  return requests
    .map(({ at = 1000, took = 0, hit, opened = 1000, limit = 600, seconds = 60, ...fields }) =>
      JSON.stringify({
        quota: 1,
        at,
        took,
        client: '172.18.0.1',
        method: 'GET',
        uri: '/api/public/menus',
        status: '200',
        upstream: '200',
        forwarded: '512',
        limit:
          hit === undefined
            ? ''
            : `limit=${limit}, remaining=${Math.max(0, limit - hit)}, reset=${Math.ceil(opened + seconds - (at - took))}`,
        policy: hit === undefined ? '' : `${limit};w=${seconds}`,
        fetch: '',
        journey: '',
        ...fields,
      }),
    )
    .join('\n');
}

/** The mark sent by the auto fixture of e2e/support/test.ts. nginx answers it with the app. */
export function journeyMark(at, { id, project, title }) {
  return {
    at,
    uri: '/index.html',
    upstream: '',
    forwarded: '',
    journey: String(new URLSearchParams({ id, project, title })),
  };
}

/** A request that another limiter also counted: its headers hide the place in the API limit. */
export const OWN_LIMITER = { hit: 1, limit: 10, seconds: 900 };

/** What nginx logs for a request the client cancelled before the backend answered. */
export const CANCELLED = { status: '499', upstream: '' };
