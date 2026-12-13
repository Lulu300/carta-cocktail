#!/usr/bin/env node
import { loadPlan, taskPrompt } from '../../docs/plan/build.mjs';

export function findTask(id) {
  const plan = loadPlan();
  if (plan.errors.length) throw new Error(plan.errors.join('\n'));
  const task = plan.byId.get(id);
  if (!task) throw new Error(`Unknown task ${id}`);
  return { task, reports: plan.reports };
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node scripts/workflow/task.mjs ID');
    const { task, reports } = findTask(process.argv[2]);
    console.log(taskPrompt(task, reports));
    if (!task.ready) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
