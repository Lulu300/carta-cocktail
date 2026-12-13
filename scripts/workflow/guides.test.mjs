import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import test from 'node:test';
import { md } from '../../docs/plan/build.mjs';
import { root } from './changes.mjs';

const read = (file) => readFileSync(join(root, file), 'utf8');
const packageGuides = ['backend/AGENTS.md', 'frontend/AGENTS.md'];

function sizeWarning(common, local) {
  const bytes = Buffer.byteLength(common) + Buffer.byteLength(local);
  if (bytes > 12 * 1024) return `combined guide size ${bytes} bytes exceeds 12 KiB`;
}

// GitHub keeps accents and drops punctuation in heading links. The plan's
// dashboard slugifies differently and also anchors table rows and bold text.
function headings(text) {
  const ids = new Set();
  md(text, {
    anchor(title, kind) {
      if (kind) return;
      const slug = title
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
        .replaceAll(' ', '-');
      let id = slug;
      for (let n = 1; ids.has(id); n++) id = `${slug}-${n}`;
      ids.add(id);
      return id;
    },
  });
  return ids;
}

function brokenLinks(file, text) {
  const links = [];
  md(text, { link: (href) => links.push(href) });
  return links.filter((href) => {
    if (/^(?:https?:|mailto:|\/\/)/i.test(href)) return false;
    const [path, fragment] = href.split('#');
    const target = path
      ? resolve(root, dirname(file), decodeURIComponent(path.split('?')[0]))
      : join(root, file);
    if (!existsSync(target) || !realpathSync(target).startsWith(root + sep)) return true;
    if (!fragment) return false;
    return (
      !target.endsWith('.md') ||
      !headings(readFileSync(target, 'utf8')).has(decodeURIComponent(fragment))
    );
  });
}

test('guide links resolve locally and each root-plus-package budget is advisory', (t) => {
  const common = read('AGENTS.md');
  for (const file of packageGuides) {
    const warning = sizeWarning(common, read(file));
    if (warning) t.diagnostic(`Warning: AGENTS.md + ${file}: ${warning}`);
  }
  const guides = [
    'AGENTS.md',
    ...packageGuides,
    ...globSync('docs/agents/**/*.md', { cwd: root }),
    'docs/plan/README.md',
    'docs/plan/github/README.md',
    'scripts/workflow/README.md',
  ];
  const broken = guides.flatMap((file) =>
    brokenLinks(file, read(file)).map((href) => `${file} → ${href}`),
  );
  assert.deepEqual(broken, []);
});

test('the 12 KiB limit counts UTF-8 bytes and allows the exact boundary', () => {
  const common = 'é'.repeat(4096);
  assert.equal(sizeWarning(common, 'x'.repeat(4096)), undefined);
  assert.match(sizeWarning(common, 'x'.repeat(4097)), /12289 bytes/);
});

test('inline links include local and relative sections but ignore code and remote URLs', () => {
  const text = [
    '[here](#guide-links-and-size) and [other](../../docs/plan/README.md#auteur)',
    '[missing](missing.md) [wrong](../../AGENTS.md#missing)',
    '[outside](../../..) [web](https://example.test/no-network)',
    '`[inline](inline.md)`',
    '```md',
    '[fenced](fenced.md)',
    '```',
  ].join('\n');
  assert.deepEqual(brokenLinks('scripts/workflow/README.md', text), [
    'missing.md',
    '../../AGENTS.md#missing',
    '../../..',
  ]);
});

test('heading fragments retain accents, distinguish repeats and skip non-heading anchors', () => {
  const text = "## L'équipe\n## L'équipe\n**bold**\n\n```\n## example\n```";
  assert.deepEqual([...headings(text)], ['léquipe', 'léquipe-1']);
});
