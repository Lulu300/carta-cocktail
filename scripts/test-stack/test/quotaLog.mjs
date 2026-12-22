/** The log lines nginx writes with quota-log.conf, from the fields a test cares about. */
export function quotaLog(requests) {
  return requests
    .map(({ at = 1000, took = 0, remaining, limit = 600, reset = 60, seconds = 60, ...fields }) => {
      const uri = fields.uri ?? '/api/public/menus';
      return JSON.stringify({
        quota: 1,
        at,
        took,
        client: '172.18.0.1',
        method: 'GET',
        uri,
        request: uri,
        status: 200,
        upstream: '200',
        limit:
          remaining === undefined ? '' : `limit=${limit}, remaining=${remaining}, reset=${reset}`,
        policy: remaining === undefined ? '' : `${limit};w=${seconds}`,
        fetch: '',
        ...fields,
      });
    })
    .join('\n');
}

/** The request of the auto fixture of e2e/support/test.ts. nginx answers it with the app. */
export function journeyMark(at, project, title) {
  return {
    at,
    uri: '/index.html',
    request: `/e2e-journey?${new URLSearchParams({ project, title })}`,
    upstream: '',
  };
}
