import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { assertionFindings } from './assertions.mjs';
import { additions } from './report.mjs';

function inspect(text, file = 'frontend/src/example.test.tsx') {
  return assertionFindings(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
}

test('flags new focused and disabled tests once, including table tests and Playwright groups', () => {
  const prior = "it.skip('existing', callback);";
  const findings = inspect(
    [
      prior,
      "it.skipIf(root)('unexplained', callback);",
      "describe.only.each([1])('group', callback);",
      "test.todo('pending');",
      '// skip: unsupported under root',
      "test.skip('explained', callback);",
      "// it.only('in a comment', callback);",
      "const text = 'test.skip()';",
      "object.only('irrelevant');",
    ].join('\n'),
  );
  const added = additions(inspect(prior), findings, new Map());
  assert.deepEqual(
    added.map(({ kind, locations }) => [kind, locations[0].line]),
    [
      ['disabled test without reason', 2],
      ['focused test', 3],
      ['disabled test without reason', 4],
    ],
  );
  assert.deepEqual(
    inspect(
      `
    test.describe.only('group', callback);
    test.skip(condition, 'requires desktop');
    test.fixme('broken', callback);
    test.describe.skip('old', callback);
  `,
      'e2e/tests/example.spec.ts',
    ).map((f) => f.symbol),
    ['test.describe.only', 'test.fixme', 'test.describe.skip'],
  );
});

test('checks tagged tables and literal Vitest options, including the skip reason', () => {
  const findings = inspect(
    [
      "it.skip.each`x | y\n ${1} | ${2}`('disabled table', callback);",
      "it.only.each`x | y\n ${1} | ${2}`('focused table', callback);",
      "it('disabled option', { skip: true }, callback);",
      "it('focused option', { only: true }, callback);",
      "describe('ordinary', { only: false, skip: false }, callback);",
      '// skip: no root sandbox',
      "it.skip.each`x | y\n ${1} | ${2}`('explained table', callback);",
      '// skip: needs a browser',
      "it('explained option', { skip: true }, callback);",
      '// skip: this cannot hide a focus',
      "describe('focused group', { only: true }, callback);",
    ].join('\n'),
  );
  assert.deepEqual(
    findings.map(({ kind, content }) => [kind, content]),
    [
      ['disabled test without reason', "'disabled table'"],
      ['focused test', "'focused table'"],
      ['disabled test without reason', "'disabled option'"],
      ['focused test', "'focused option'"],
      ['focused test', "'focused group'"],
    ],
  );
});

test('flags discarded async assertions and leaves awaited, returned and synchronous ones alone', () => {
  const findings = inspect(`
    expect(value).resolves.toBe(1);
    void expect(value).rejects.not.toThrow();
    expect.poll(() => count).toBe(3);
    waitFor(() => expect(counter).toBe(4));
    expect(element).toBeVisible();
    await expect(value).resolves.toBe(1);
    await Promise.all([expect(value).resolves.toBe(1)]);
    const check = () => expect(value).rejects.toThrow();
    function check2() { return expect(value).rejects.toThrow(); }
  `);
  assert.ok(findings.every((f) => f.kind === 'unawaited async assertion'));
  assert.deepEqual(
    findings.map((f) => f.locations[0].line),
    [2, 3, 4, 5],
  );
  assert.deepEqual(
    inspect(
      `
    expect(locator).not.toBeVisible();
    await expect(locator).toHaveText("ready");
    expect(value).toEqual(2);
  `,
      'e2e/tests/example.spec.ts',
    ).map((f) => f.symbol),
    ['expect.not.toBeVisible'],
  );
});
