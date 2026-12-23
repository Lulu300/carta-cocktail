// Runs the fake worker once per scenario named on the command line, as run.mjs does with its own.
import { join } from 'node:path';
import { runWorkers } from '../../bench.mjs';

try {
  const worker = [join(import.meta.dirname, 'worker.mjs')];
  const results = await runWorkers(process.argv.slice(2), worker, { stopTimeoutMs: 1_000 });
  console.log(JSON.stringify(results));
} catch (error) {
  console.error(error.message);
  process.exitCode ||= 1;
}
