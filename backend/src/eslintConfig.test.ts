import { describe, it, expect } from 'vitest';
import path from 'path';
import { ESLint } from 'eslint';

// Runs the package's own ESLint config on small in-memory examples, given the path of a file
// tsconfig.json covers. Nothing is written, so no example can fail `npm run lint`.

const BACKEND_DIR = path.resolve(__dirname, '..');
const EXAMPLE_FILE = path.join(BACKEND_DIR, 'src/serverTimeouts.ts');
// The first typed lint loads the whole TypeScript project
const PROJECT_LOAD_TIMEOUT_MS = 60_000;

const eslint = new ESLint({ cwd: BACKEND_DIR });

async function brokenRules(code: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath: EXAMPLE_FILE });
  return result.messages.map((message) => message.ruleId);
}

describe('typed ESLint rules', () => {
  it(
    'should report a promise nobody handles',
    async () => {
      const save = 'export async function save(): Promise<void> {}\n';
      expect(await brokenRules(`${save}save();\n`)).toEqual([
        '@typescript-eslint/no-floating-promises',
      ]);
      expect(await brokenRules(`${save}save().catch(console.error);\n`)).toEqual([]);
    },
    PROJECT_LOAD_TIMEOUT_MS,
  );

  it(
    'should report an async callback where no promise is expected',
    async () => {
      const close = 'export declare function close(done: () => void): void;\n';
      expect(await brokenRules(`${close}close(async () => {});\n`)).toEqual([
        '@typescript-eslint/no-misused-promises',
      ]);
      expect(await brokenRules(`${close}close(() => {});\n`)).toEqual([]);
    },
    PROJECT_LOAD_TIMEOUT_MS,
  );

  it('should leave the generated and compiled files out', async () => {
    const isIgnored = (file: string) => eslint.isPathIgnored(path.join(BACKEND_DIR, file));
    expect(await isIgnored('src/generated/prisma/client.ts')).toBe(true);
    expect(await isIgnored('dist/index.js')).toBe(true);
    expect(await isIgnored('src/index.ts')).toBe(false);
  });
});
