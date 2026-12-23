// Stands in for ../../worker.mjs, which needs the backend packages.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [scenario, dir] = [JSON.parse(process.argv[2]), process.argv[3]];
writeFileSync(join(dir, 'data'), scenario);
// Ends by itself: even a test that could not stop it leaves nothing running for long
const stayAlive = 'setTimeout(() => {}, 60_000);';

/** A child in the same group, as the Prisma CLI is. */
function startChild(code) {
  const child = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  child.stdout.once('data', () => console.error(`Child process: ${child.pid}`));
}

if (scenario === 'fail') process.exit(3);
if (scenario === 'hang' || scenario === 'stubborn') {
  const ignore = scenario === 'stubborn' ? "process.on('SIGTERM', () => {});" : '';
  if (ignore) process.on('SIGTERM', () => {});
  startChild(`${ignore}console.log('ready');${stayAlive}`);
  setTimeout(() => {}, 60_000);
} else {
  if (scenario === 'linger') setTimeout(() => {}, 60_000);
  if (scenario === 'silent') process.disconnect();
  else process.send({ scenario, dir }, () => process.disconnect());
}
