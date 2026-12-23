#!/usr/bin/env node
// Validates release notes with the same rules on a pull request and on a tag.
//
// Usage, from the repository root:
//   release-notes.mjs tag <version>       the notes a tag publishes (release.yml)
//   release-notes.mjs changed <base ref>  the notes changed since the merge base (ci.yml)
// `tag` writes path=<notes file> to $GITHUB_OUTPUT.
// Exit code: 1 when a file breaks a rule, 2 when the check could not run.
//
// yq reads the YAML. Both workflows use the one of the runner image.

import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { annotation } from './annotation.mjs';

const DIR = 'docs/releases';
const NUMBER = '(0|[1-9][0-9]*)';
const VERSION = new RegExp(`^${NUMBER}\\.${NUMBER}\\.${NUMBER}(-rc\\.${NUMBER})?$`);

const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
const notesOf = (version) => `${DIR}/v${version}.md`;

function checkYq() {
  const { stdout } = spawnSync('yq', ['--version'], { encoding: 'utf8' });
  // Another tool of the same name does not know --front-matter
  if (!stdout?.includes('mikefarah/yq')) {
    throw new Error('yq 4 (https://github.com/mikefarah/yq) is required to read the front matter');
  }
  console.log(stdout.trim());
}

/** Result of a yq expression on the front matter. `failure` holds the reason yq gives. */
function query(file, expression) {
  const result = spawnSync('yq', ['--front-matter=extract', expression, file], {
    encoding: 'utf8',
  });
  if (result.error || result.status === null) {
    throw new Error(`yq did not finish on ${file}`, { cause: result.error });
  }
  if (result.status !== 0) return { failure: result.stderr.trim() };
  return { value: result.stdout.replace(/\n+$/, '') };
}

/** Broken rules of a notes file, as { file, rule, message }. */
function validateNotes(file) {
  const problem = (rule, message) => ({ file, rule, message });
  if (!isFile(file)) return [problem('missing', 'The notes are not a readable file')];

  // yq accepts both cases below, and the release body would then show the raw
  // front matter: yq reads a file without the opening --- as plain YAML, and a
  // CRLF file's first line is "---\r"
  const content = readFileSync(file, 'utf8');
  if (content.includes('\r')) {
    return [problem('line-endings', 'The notes file has CR characters: use LF line endings')];
  }
  const [opening, ...lines] = content.split('\n');
  if (opening !== '---') {
    return [problem('front-matter', 'The notes file must start with a --- line (front matter)')];
  }
  // yq stops at the first line that starts with ---, whatever follows. The
  // release body and the in-app guide only stop at an exact --- line: they would
  // drop the text or the actions of a note closed in any other way
  if (lines.find((line) => line.startsWith('---')) !== '---') {
    return [problem('front-matter', 'Close the front matter with a line that is exactly ---')];
  }

  const version = query(file, '.version');
  if (version.failure !== undefined) {
    return [problem('yaml', `The front matter is not valid YAML. ${version.failure}`)];
  }
  const problems = [];
  // The front matter must name the version of the file it is in
  const expected = basename(file, '.md').replace(/^v/, '');
  if (version.value !== expected) {
    problems.push(
      problem('version', `Front matter version is '${version.value}', expected '${expected}'`),
    );
  }
  // Shape read by the in-app upgrade guide
  if (query(file, '(.breaking | tag) == "!!bool"').value !== 'true') {
    problems.push(problem('breaking', 'The front matter needs breaking (true or false)'));
  }
  const actions = `
    (.required_actions | tag) == "!!seq" and
    ([.required_actions[] | select((.when == "before" or .when == "after") and (.action | tag) == "!!str" and .action != "")] | length) == (.required_actions | length)
  `;
  if (query(file, actions).value !== 'true') {
    problems.push(
      problem(
        'required-actions',
        'The front matter needs required_actions (a list of { when: before|after, action: "..." }, or [])',
      ),
    );
  }
  return problems;
}

function checkTag(version) {
  if (!VERSION.test(version)) throw new Error(`Invalid version: ${version}`);
  // A pre-release without its own file uses the notes of its target version
  const candidates = [...new Set([version, version.split('-')[0]])].map(notesOf);
  const file = candidates.find(isFile);
  if (!file) {
    const message = `Missing release notes: ${candidates.join(' or ')} (copy ${DIR}/TEMPLATE.md)`;
    return [{ file: candidates[0], rule: 'missing', message }];
  }
  const problems = validateNotes(file);
  if (!problems.length) {
    console.log(`Release notes: ${file}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `path=${file}\n`);
  }
  return problems;
}

function listFiles(...args) {
  // Without the option, git diff may refresh the author's index
  const command = ['--no-optional-locks', ...args, '--', `${DIR}/`];
  const output = execFileSync('git', command, { encoding: 'utf8' });
  return output.split('\0').filter(Boolean);
}

/** Notes of the working tree that differ from the merge base, before or after `git add`. */
function changedNotes(baseRef) {
  // A renamed file counts as a new one, a deleted file has nothing to validate
  const options = ['--name-only', '--no-renames', '--diff-filter=d', '-z', '--end-of-options'];
  const files = new Set([
    ...listFiles('diff', '--merge-base', ...options, baseRef),
    // git diff leaves out a file that was never added
    ...listFiles('ls-files', '--others', '--exclude-standard', '-z'),
  ]);
  // A digit tells notes from the template or a README
  return [...files].filter((file) => /\d.*\.md$/is.test(basename(file)));
}

function checkChanged(baseRef) {
  const files = changedNotes(baseRef);
  if (!files.length) console.log('No release notes changed');

  return files.flatMap((file) => {
    const version = /^v(.+)\.md$/s.exec(basename(file))?.[1];
    if (!version || !VERSION.test(version) || file !== notesOf(version)) {
      const message = `No tag reads this file: expected ${DIR}/vX.Y.Z.md or ${DIR}/vX.Y.Z-rc.N.md`;
      return [{ file, rule: 'file-name', message }];
    }
    const problems = validateNotes(file);
    console.log(`${file}: ${problems.length ? 'invalid' : 'valid'}`);
    return problems;
  });
}

function main() {
  const [mode, argument, ...rest] = process.argv.slice(2);
  const check = { tag: checkTag, changed: checkChanged }[mode];
  if (!check || !argument || rest.length) {
    throw new Error('Usage: release-notes.mjs tag <version> | changed <base ref>');
  }
  checkYq();
  const problems = check(argument);
  for (const { file, rule, message } of problems) {
    console.log(annotation('error', { file, title: `release-notes/${rule}` }, message));
  }
  if (problems.length) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.log(annotation('error', { title: 'release-notes' }, error.message));
    process.exitCode = 2;
  }
}
