import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function fakeDocker(t, scenario) {
  const dir = mkdtempSync(join(tmpdir(), 'carta.'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'docker'), readFileSync(join(import.meta.dirname, 'docker.sh')), {
    mode: 0o755,
  });
  writeFileSync(join(dir, 'calls'), '');
  const env = {
    PATH: `${dir}:${process.env.PATH}`,
    TMPDIR: dir,
    SCENARIO: scenario,
    NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
  };
  return { dir, env };
}
