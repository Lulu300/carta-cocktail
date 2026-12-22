import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { stack } from './stack';

/**
 * Lists the journeys Playwright ran, for the launcher: it compares them with the marks of the
 * quota log (`checkedTarget` in test.ts), so that no request is credited to another journey.
 */
export default class JourneysReporter implements Reporter {
  private readonly ran: { id: string; project: string; title: string; status: string }[] = [];

  printsToStdio(): boolean {
    return false;
  }

  onTestEnd({ id, title, parent }: TestCase, { status }: TestResult): void {
    if (status === 'skipped') return;
    this.ran.push({ id, project: parent.project()?.name ?? '', title, status });
  }

  onEnd(): void {
    writeFileSync(join(stack.directory, 'journeys.json'), JSON.stringify(this.ran));
  }
}
