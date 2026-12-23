import assert from 'node:assert/strict';
import test from 'node:test';
import { foreignBottles, menuRows } from '../dataset.mjs';
import { parseOptions } from '../options.mjs';
import { markdown, summarize, totalReads } from '../report.mjs';

test('the rows are the same on every call, and the useful cellar for every menu size', () => {
  assert.deepEqual(menuRows(60), menuRows(60));
  const [small, large] = [menuRows(10), menuRows(120)];
  for (const model of ['category', 'bottle', 'ingredient', 'unit']) {
    assert.deepEqual(small[model], large[model]);
  }
  assert.equal(large.cocktail.length, 120);
  assert.equal(large.cocktailIngredient.length, 600);
});

test('a recipe keeps its own texts in every menu size', () => {
  const textsOf = ({ cocktail, cocktailInstruction }) =>
    cocktail.map(({ id, description }) => [
      description,
      cocktailInstruction.filter(({ cocktailId }) => cocktailId === id).map(({ text }) => text),
    ]);
  const texts = textsOf(menuRows(120));
  assert.deepEqual(textsOf(menuRows(10)), texts.slice(0, 10));
  assert.equal(new Set(texts.map(([description]) => description)).size, 120);
  assert.equal(new Set(texts.map(([, steps]) => steps.join())).size, 120);
  assert.ok(texts.every(([, steps]) => steps.length === 4));
});

test('no recipe can draw from a foreign bottle', () => {
  const { bottle, category, cocktailIngredient, cocktailPreferredBottle } = menuRows(120);
  const foreign = foreignBottles(2_000);
  const used = new Set(cocktailIngredient.map(({ categoryId }) => categoryId));
  const useful = new Set(bottle.map(({ id }) => id));
  const known = new Set(category.map(({ id }) => id));
  assert.equal(new Set(foreign.map(({ id }) => id)).size, 2_000);
  assert.ok(foreign.every(({ id }) => !useful.has(id)));
  assert.ok(foreign.every(({ categoryId }) => known.has(categoryId) && !used.has(categoryId)));
  const named = [...cocktailIngredient, ...cocktailPreferredBottle].map(({ bottleId }) => bottleId);
  assert.ok(named.every((id) => id === undefined || useful.has(id)));
});

test('the default sizes are those of the study', () => {
  assert.deepEqual(parseOptions([]), {
    recipes: [10, 60, 120],
    bottles: [0, 2_000, 10_000],
    warmup: 10,
    samples: 50,
    json: undefined,
  });
});

for (const args of [
  ['--recipes', '0'],
  ['--recipes', '10,'],
  ['--bottles', '-1'],
  ['--samples', '0'],
  ['--warmup', '1.5'],
  ['--limit', '5'],
]) {
  test(`${args.join(' ')} is refused`, () => assert.throws(() => parseOptions(args)));
}

test('the summary gives the median and the nearest-rank 95th percentile', () => {
  const samples = Array.from({ length: 20 }, (_, index) => 20 - index);
  assert.deepEqual(summarize(samples), { median: 10.5, p95: 19, min: 1, max: 20 });
  assert.deepEqual(summarize([3, 1, 2]), { median: 2, p95: 3, min: 1, max: 3 });
});

test('the report separates recipes, foreign stock and photos, each with its method', () => {
  const reads = {
    Bottle: { statements: 2, rows: 40, bytes: 2_000 },
    Unit: { statements: 1, rows: 2, bytes: 500 },
  };
  assert.deepEqual(totalReads(reads), { statements: 3, rows: 42, bytes: 2_500 });
  const step = { databaseBytes: 200_000, reads, timesMs: [1, 2, 3] };
  const report = markdown({
    environment: {
      sha: 'abc',
      dirty: true,
      date: '2026-12-23',
      node: '26',
      platform: 'linux x64',
      cpu: 'CPU',
      loadAverage: [1, 2, 3],
    },
    options: { warmup: 1, samples: 3 },
    results: [
      {
        recipes: 10,
        sqlite: '3',
        journalMode: 'wal',
        created: { rows: { cocktail: 10, bottle: 36 } },
        images: { bytes: { '.webp': 90_000, '-480.webp': 10_000 } },
        response: {
          sha256: 'f'.repeat(64),
          available: 6,
          bytes: 9_000,
          gzipBytes: 1_000,
          parts: { lines: 5_000, instructions: 3_000, rest: 1_000 },
        },
        measures: [
          { ...step, bottles: 2_000, back: false, created: { rows: 2_000, ms: 12 } },
          { ...step, bottles: 2_000, back: true, created: { rows: 2_000, ms: 11 } },
        ],
      },
    ],
  });
  assert.match(report, /Commit abc \(dirty\)/);
  assert.equal(report.match(/^## /gm).length, 5);
  assert.equal(report.match(/^Method: /gm).length, 5);
  assert.ok(report.includes('| 10 | 2,000 (back) | 46 | 2,000 | 11.0 | 200.0 |'));
  assert.ok(report.includes('| 10 | 2,000 | 3 | 42 | 40 | 2.5 | 2.0 |'));
  assert.ok(report.includes('| 10 | 6 | 9.0 | 5.0 | 3.0 | 1.0 | 1.0 | `ffffffffffff` |'));
  assert.ok(report.includes('| 10 | 90.0 | 10.0 |'));
  assert.ok(report.includes('| 10 | 2,000 | 2.0 | 3.0 | 1.0 | 3.0 |'));
});
