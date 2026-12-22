#!/usr/bin/env node
// Runs actionlint on the workflows and ShellCheck on the shell scripts, at HEAD
// and at its merge base with the given ref. What the merge base already had is
// reported apart. A new error fails the check, a new style diagnostic does not.
//
// Usage, from the repository root: workflow-lint.mjs <base ref>
// Prints the report, or in a GitHub job adds it to the summary and prints annotations.
// Exit code: 1 on a new error, 2 when the check could not run.
//
// It reads committed files and never runs them. A pull request can silence a
// diagnostic in .github/actionlint.yaml or with a shellcheck comment, both
// visible in its diff. .shellcheckrc is ignored.

import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { annotation } from './annotation.mjs';

const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const SHELL = /\.(sh|bash)$/;

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function toolVersion(tool, flag) {
  const { status, stdout } = spawnSync(tool, [flag], { encoding: 'utf8' });
  const version = /\d+\.\d+\.\d+/.exec(stdout)?.[0];
  if (status !== 0 || !version) throw new Error(`${tool} is not available`);
  return `${tool} ${version}`;
}

/** JSON report of a linter. Both exit with 0 without findings and 1 with some. */
function runLinter(tool, args, cwd) {
  const { status, stdout, stderr, error } = spawnSync(tool, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (status !== 0 && status !== 1) {
    throw new Error(`${tool} failed (${error?.message ?? status}): ${stderr ?? ''}`);
  }
  try {
    return JSON.parse(stdout);
  } catch {
    throw new Error(`${tool} did not return JSON: ${stderr}`);
  }
}

/** Copies the files to check, and the configuration and local actions actionlint reads. */
function extract(ref, dir) {
  // actionlint only resolves local workflows and actions inside a repository
  mkdirSync(join(dir, '.git'));
  const files = [];
  for (const entry of git('ls-tree', '-r', '-z', ref).split('\0').filter(Boolean)) {
    const [, mode, object, path] = /^(\d+) \w+ (\w+)\t(.+)$/s.exec(entry);
    // Regular files only: a link could point outside the copy
    if (!mode.startsWith('100')) continue;
    if (!path.startsWith('.github/') && !SHELL.test(path)) continue;
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), execFileSync('git', ['cat-file', 'blob', object]));
    files.push(path);
  }
  return files;
}

function lintWorkflows(files, dir) {
  if (!files.length) return [];
  const args = ['-shellcheck=shellcheck', '-pyflakes=', '-format={{json .}}', '--', ...files];
  return runLinter('actionlint', args, dir).map(({ filepath, line, kind, message }) => {
    // ShellCheck on a `run:` block, positions relative to the block
    const script = /: (SC\d+):(\w+):\d+:\d+: (.*)$/s.exec(kind === 'shellcheck' ? message : '');
    const [rule, level, text] = script?.slice(1) ?? [kind, 'error', message];
    return { file: filepath, line, rule, level, message: text };
  });
}

function lintScripts(files, dir) {
  if (!files.length) return [];
  // ./ keeps a name starting with - from being read as an option
  const args = ['--norc', '--format=json1', ...files.map((file) => `./${file}`)];
  return runLinter('shellcheck', args, dir).comments.map(({ file, line, code, level, message }) => {
    return { file: file.slice(2), line, rule: `SC${code}`, level, message };
  });
}

function lint(ref) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'carta.')));
  try {
    const files = extract(ref, dir);
    const findings = [
      ...lintWorkflows(
        files.filter((file) => WORKFLOW.test(file)),
        dir,
      ),
      ...lintScripts(
        files.filter((file) => SHELL.test(file)),
        dir,
      ),
    ];
    return findings.map((finding) => {
      const lines = readFileSync(join(dir, finding.file), 'utf8').split('\n');
      return { ...finding, source: lines[finding.line - 1]?.trim() };
    });
  } finally {
    rmSync(dir, { recursive: true });
  }
}

function renamedFiles(base, head) {
  const fields = git('diff', '--name-status', '--diff-filter=R', '-M', '-z', base, head).split(
    '\0',
  );
  const renames = new Map();
  for (let i = 0; i + 2 < fields.length; i += 3) renames.set(fields[i + 1], fields[i + 2]);
  return renames;
}

/** Splits the findings at HEAD between those of the merge base and new ones. */
export function classify(before, after, renames = new Map()) {
  // Line numbers move with unrelated edits: the text of the line identifies a
  // finding. Some actionlint messages quote the position of another line.
  // Limit: actionlint only gives the `run: |` line for a finding inside a block.
  // One fixed in a block hides the same one, error or not, added to another
  // block of the file that starts with the same line.
  const fingerprint = ({ file, rule, message, source }) =>
    JSON.stringify([file, rule, message.replace(/line:\d+,col:\d+/g, ''), source]);

  const known = new Map();
  for (const finding of before) {
    const id = fingerprint({ ...finding, file: renames.get(finding.file) ?? finding.file });
    known.set(id, (known.get(id) ?? 0) + 1);
  }
  const result = { errors: [], style: [], historical: [] };
  for (const finding of after) {
    const id = fingerprint(finding);
    const count = known.get(id) ?? 0;
    if (count) known.set(id, count - 1);
    const group = count ? 'historical' : finding.level === 'error' ? 'errors' : 'style';
    result[group].push(finding);
  }
  return result;
}

const SECTIONS = {
  errors: 'New errors (the check fails)',
  style: 'New style diagnostics (informational)',
  historical: 'Already in the base (informational)',
};

export function markdown({ base, head, tools, groups }) {
  const lines = ['## Workflow and shell checks', ''];
  lines.push(`Compared \`${head}\` with merge base \`${base}\` (${tools.join(', ')}).`);
  for (const [group, title] of Object.entries(SECTIONS)) {
    lines.push('', `### ${title}: ${groups[group].length}`, '');
    for (const { file, line, rule, level, message } of groups[group]) {
      // Indented code: names and messages are shown as they are
      lines.push(`    ${file}:${line} ${rule} (${level}) ${message}`.replace(/[\r\n]+/g, ' '));
    }
  }
  return lines.join('\n');
}

function main() {
  const [ref, ...rest] = process.argv.slice(2);
  if (!ref || rest.length) throw new Error('Usage: workflow-lint.mjs <base ref>');
  const tools = [toolVersion('actionlint', '-version'), toolVersion('shellcheck', '--version')];
  const head = git('rev-parse', 'HEAD').trim();
  const target = git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`).trim();
  const base = git('merge-base', target, head).trim();
  const groups = classify(lint(base), lint(head), renamedFiles(base, head));

  const report = markdown({ base, head, tools, groups });
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    // The runner looks for commands in the log, and the report quotes names and
    // messages as they are: only escaped annotations may go there.
    appendFileSync(summary, `${report}\n`);
    for (const { file, line, rule, level, message } of [...groups.errors, ...groups.style]) {
      const type = { error: 'error', warning: 'warning' }[level] ?? 'notice';
      console.log(annotation(type, { file, line, title: rule }, message));
    }
  } else {
    console.log(report);
  }
  if (groups.errors.length) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.log(annotation('error', { title: 'workflow-lint' }, error.message));
    process.exitCode = 2;
  }
}
