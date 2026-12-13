import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { join } from 'node:path';

export function selectHistory(runs, branch, api) {
  const successes = [];
  for (const run of runs) {
    if (run.headBranch !== branch || !['schedule', 'workflow_dispatch'].includes(run.event)) continue;
    const id = run.databaseId;
    // Run listings expose only the latest attempt, which may be this very rerun.
    for (let attempt = run.attempt; attempt > 0; attempt--) {
      const result = attempt === run.attempt ? run : api(`${id}/attempts/${attempt}`);
      if (result.conclusion === 'success')
        successes.push({ id, attempt, updated: result.updatedAt ?? result.updated_at });
    }
  }

  const sorted = successes.sort((a, b) => b.updated.localeCompare(a.updated));
  for (const [index, { id, attempt }] of sorted.entries()) {
    const name = `dependency-watch-${attempt}`;
    const { artifacts } = api(`${id}/artifacts?name=${name}`);
    if (artifacts.some((file) => file.name === name && file.expired === false))
      return { id, name, missing: index > 0 };
  }
  return { missing: successes.length > 0 };
}

if (import.meta.main) {
  const { GITHUB_REF_NAME: branch, GITHUB_REPOSITORY: repo, RUNNER_TEMP: directory } = process.env;
  const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' });
  const runs = gh(
    'run', 'list',
    '--workflow', 'dependency-watch.yml',
    '--branch', branch,
    '--limit', '1000',
    '--json', 'databaseId,attempt,updatedAt,headBranch,event,conclusion',
  );
  const history = selectHistory(JSON.parse(runs), branch, (path) =>
    JSON.parse(gh('api', `repos/${repo}/actions/runs/${path}`)),
  );
  if (history.missing) {
    const fallback = history.id ? 'the last available artifact' : 'the blocked plan';
    console.log(`::warning::Watch history expired or missing. Comparing with ${fallback}.`);
  }
  if (history.id) {
    gh('run', 'download', String(history.id), '-n', history.name, '-D', directory);
    if (!statSync(join(directory, 'dependency-watch.json')).size) throw new Error('Empty history');
  }
}
