import { appendFileSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';

/** Annotation of a duration measured by a journey, repeated in the summary. */
export const TIMING = 'timing';

const cell = (text: string) => text.replaceAll('|', '\\|');

/**
 * Durations and first error line of each test, as Markdown: in the summary of the GitHub job,
 * or in the terminal. The trace and the full error stay in the Playwright report.
 */
export default class SummaryReporter implements Reporter {
  private readonly rows: string[] = [];

  printsToStdio(): boolean {
    return false;
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const timings = result.annotations
      .filter(({ type }) => type === TIMING)
      .map(({ description }) => description ?? '');
    const cause = stripVTControlCharacters(result.error?.message ?? '').split('\n')[0];
    const columns = [
      test.parent.project()?.name ?? '',
      test.title,
      result.status,
      `${(result.duration / 1000).toFixed(1)} s`,
      [...timings, cause].filter(Boolean).join(', '),
    ];
    this.rows.push(`| ${columns.map(cell).join(' | ')} |`);
  }

  onEnd(): void {
    const table = [
      '| Project | Journey | Result | Duration | Timings and cause |',
      '| --- | --- | --- | --- | --- |',
      ...this.rows,
      '',
    ].join('\n');
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table);
    else console.log(`\n${table}`);
  }
}
