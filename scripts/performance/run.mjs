#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { backendWorker, root, runWorkers, schedule } from './bench.mjs';
import { parseOptions } from './options.mjs';
import { markdown } from './report.mjs';

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

async function main() {
  const { json, ...options } = parseOptions(process.argv.slice(2));
  if (json && existsSync(json)) throw new Error(`${json} already exists`);
  const environment = {
    sha: git('rev-parse', 'HEAD'),
    dirty: git('status', '--porcelain') !== '',
    date: new Date().toISOString(),
    node: process.versions.node,
    platform: `${process.platform} ${process.arch}`,
    cpu: cpus()[0]?.model ?? 'unknown CPU',
    loadAverage: loadavg(),
  };
  const { warmup, samples } = options;
  const steps = schedule(options.bottles);
  const jobs = options.recipes.map((recipes) => ({ recipes, steps, warmup, samples }));
  const results = await runWorkers(jobs, backendWorker());
  const report = { environment, options, results };
  console.log(markdown(report));
  if (json) writeFileSync(json, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode ||= 1;
}
