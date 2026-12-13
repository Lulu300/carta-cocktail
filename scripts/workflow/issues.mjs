#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import {
  CRITICITES,
  EFFORTS,
  LANES,
  OWNERS,
  STATUSES,
  acceptanceCriteria,
  evaluateTasks,
  knownScope,
  loadPlan,
  recommendLot,
  taskBranches,
  validTaskId,
} from '../../docs/plan/build.mjs';

const repository = 'Lulu300/carta-cocktail';
const base = `https://github.com/${repository}`;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const line = (s) =>
  typeof s === 'string' && s.length > 0 && s.trim() === s && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(s);
const lines = (list) => Array.isArray(list) && list.every(line);
const unique = (list) => [...new Set(list)];

function index(records, kind) {
  const result = new Map();
  for (const record of records) {
    const number = record?.number;
    if (!positive(number)) throw new Error(`${kind} sans numéro valide`);
    if (result.has(number) && !isDeepStrictEqual(result.get(number), record)) {
      throw new Error(`${kind} #${number} contradictoire`);
    }
    result.set(number, record);
  }
  return result;
}

function readPages({ version, repo, pages, triage }) {
  if (version !== 1 || repo !== repository || !Array.isArray(triage)) {
    throw new Error('Dépôt ou format de simulation invalide');
  }
  if (
    !Array.isArray(pages) ||
    !pages.length ||
    pages.some(
      (page, i) =>
        page?.page !== i + 1 ||
        page.hasNextPage !== Boolean(pages[i + 1]) ||
        !Array.isArray(page.issues) ||
        !Array.isArray(page.openPRs),
    )
  )
    throw new Error('Pagination incomplète ou incohérente');

  // Never read titles, descriptions, labels or purported approvals from public reports.
  const issues = index(
    pages
      .flatMap((p) => p.issues)
      .map(({ number, state, revision }) => ({ number, state, revision })),
    'Issue',
  );
  const prs = index(
    pages.flatMap((p) => p.openPRs),
    'PR',
  );
  const reviews = index(triage, 'Triage');
  for (const n of reviews.keys()) {
    if (!issues.has(n)) throw new Error(`Issue #${n} absente`);
  }
  return { issues, prs, reviews };
}

function validPaths(touches) {
  return (
    lines(touches) &&
    knownScope({ touches }) &&
    touches.every((s) => !s.includes('"') && !s.startsWith('~') && !s.split('/').includes('.git'))
  );
}

function validDecisions(links) {
  return (
    lines(links) &&
    links.every((link) => {
      if (!link.startsWith(`${base}/`) || /[\s<>()\\]/.test(link)) return false;
      // URL resolves both literal and encoded parent segments before we check the repository.
      return new URL(link).pathname.startsWith(`/${repository}/`);
    })
  );
}

function invalidReview({ revision, state }, review) {
  if (!review) return 'signalement non qualifié';
  if (state === 'reopened') return 'réouverture';
  if (
    !['open', 'closed'].includes(state) ||
    (state === 'closed') !== ['done', 'dropped'].includes(review.status)
  ) {
    return 'états contradictoires';
  }
  for (const [field, values] of Object.entries({
    lane: LANES,
    effort: EFFORTS,
    criticite: CRITICITES,
    owner: OWNERS,
    status: STATUSES,
  })) {
    if (!line(review[field]) || !Object.hasOwn(values, review[field])) return `${field} invalide`;
  }
  if (!line(review.title) || review.title.includes('\\') || !lines(review.depends_on))
    return 'triage incomplet';
  if (!validPaths(review.touches)) return 'périmètre invalide';
  if (
    !Array.isArray(review.criteria) ||
    !review.criteria.length ||
    review.criteria.some(
      (c) => !line(c?.text) || typeof c.done !== 'boolean' || (review.status === 'done' && !c.done),
    )
  ) {
    return 'critères incomplets';
  }
  if (!validDecisions(review.decisions)) return 'liens de décision invalides';
  if (review.status === 'blocked' ? !line(review.hold) : review.hold !== undefined) {
    return 'attente incohérente';
  }
  const { id, status, owner, touches, depends_on } = review;
  if (
    !positive(revision) ||
    !isDeepStrictEqual(review.approved, { revision, id, status, owner, touches, depends_on })
  ) {
    return 'qualification absente ou périmée';
  }
}

function checklist(criteria) {
  return criteria.map((c) => `- [${c.done ? 'x' : ' '}] ${c.text}`).join('\n');
}

function indexAliases(reviews, local) {
  const aliases = new Map(local.map(({ id }) => [id, id]));
  const ids = new Set();
  for (const { number, id } of reviews.values()) {
    if (!validTaskId(id) || ids.has(id)) {
      throw new Error(`Identifiant absent, invalide ou ambigu pour #${number}`);
    }
    ids.add(id);
    for (const ref of [id, `#${number}`, `${base}/issues/${number}`]) aliases.set(ref, id);
  }

  return aliases;
}

function readIssues(issues, reviews, { tasks: local, branches }) {
  const aliases = indexAliases(reviews, local);
  const tasks = new Map(local.map((t) => [t.id, { ...t }]));
  for (const issue of issues.values()) {
    const { number } = issue;
    const review = reviews.get(number);
    const id = review?.id ?? `#${number}`;
    const url = `${base}/issues/${number}`;
    const invalid = invalidReview(issue, review);
    const dependencies = invalid ? [] : unique(review.depends_on.map((ref) => aliases.get(ref)));
    const problem = invalid ?? (dependencies.includes(undefined) ? 'dépendance inconnue' : null);
    if (problem) {
      // A changed ID must not hide an existing branch under the last approved ID.
      const reserved = [review, review?.approved].some(
        (entry) =>
          tasks.has(entry?.id) ||
          ['in-progress', 'review'].includes(entry?.status) ||
          taskBranches(entry?.id, branches).length,
      );
      if (reserved) {
        throw new Error(`${id} : ${problem}`);
      }
      const decisions = validDecisions(review?.decisions) ? review.decisions : [];
      tasks.set(id, {
        id,
        url,
        decisions,
        problem,
        status: 'blocked',
        depends_on: [],
        touches: [],
      });
      continue;
    }

    const { title, lane, owner, criticite, effort, status, touches, criteria, decisions, hold } =
      review;
    const fields = {
      title,
      lane,
      owner,
      criticite,
      effort,
      status,
      touches,
      depends_on: dependencies,
    };
    const card = tasks.get(id);
    if (
      card &&
      (acceptanceCriteria(card.body) !== checklist(criteria) ||
        Object.keys(fields).some((key) => !isDeepStrictEqual(card[key], fields[key])))
    ) {
      throw new Error(`${id} : divergence entre la fiche et le triage`);
    }
    tasks.set(id, {
      ...card,
      id,
      url,
      phase: id[0],
      file: url,
      ...fields,
      criteria,
      decisions,
      hold,
    });
  }
  return { tasks, aliases };
}

function localPRClaims(tasks, prs) {
  const claims = new Map();
  const prefix = `${base}/pull/`;
  for (const { id, pr } of tasks.values()) {
    if (!pr) continue;
    // Historical cards also use #123, repository URLs and comma-separated lists.
    for (const part of String(pr).split(',')) {
      const ref = part.trim();
      const raw = ref.startsWith(prefix) ? ref.slice(prefix.length) : ref.replace(/^#/, '');
      const number = Number(raw);
      if (!/^[1-9]\d*$/.test(raw) || !positive(number))
        throw new Error(`${id} : PR locale invalide`);
      if (!prs.has(number)) continue;
      if (claims.has(number) && claims.get(number) !== id) {
        throw new Error(`PR #${number} : plusieurs fiches locales`);
      }
      claims.set(number, id);
    }
  }
  return claims;
}

function reservePRs(prs, tasks, aliases, issues) {
  const claims = localPRClaims(tasks, prs);
  const reserved = new Set();
  for (const { number, touches, refs } of prs.values()) {
    const id = `PR #${number}`;
    if (!validPaths(touches) || !lines(refs) || issues.has(number)) {
      throw new Error(`${id} : périmètre ou références invalides`);
    }
    const ids = unique(refs.map((ref) => aliases.get(ref)));
    if (ids.length > 1 || ids.includes(undefined))
      throw new Error(`${id} : référence ambiguë ou inconnue`);
    const linked = tasks.get(ids[0]);
    const claim = claims.get(number);
    if (claim && claim !== ids[0]) {
      throw new Error(`${id} : divergence entre la fiche et les références de la PR`);
    }
    if (linked) {
      if (
        reserved.has(linked.id) ||
        (linked.pr && !claim) ||
        linked.problem ||
        !validPaths(linked.touches) ||
        ['done', 'dropped', 'blocked'].includes(linked.status)
      ) {
        throw new Error(`${id} : réservation incohérente pour ${linked.id}`);
      }
      reserved.add(linked.id);
      linked.pr ||= String(number);
      linked.status = 'review';
      linked.plannedTouches = linked.touches;
      linked.touches = unique([...linked.touches, ...touches]);
      continue;
    }
    // An unrelated PR, including Dependabot, still reserves its full diff.
    tasks.set(id, {
      id,
      status: 'review',
      owner: 'agent',
      depends_on: [],
      touches,
    });
  }
}

export function simulate(snapshot, plan = { tasks: [], errors: [] }) {
  if (plan.errors.length) throw new Error(plan.errors.join('\n'));
  const { issues, prs, reviews } = readPages(snapshot);
  const { tasks, aliases } = readIssues(issues, reviews, plan);
  reservePRs(prs, tasks, aliases, issues);
  const all = [...tasks.values()];
  const errors = [];
  evaluateTasks(all, errors, plan.branches);
  if (errors.length) throw new Error(errors.join('\n'));
  for (const task of all) {
    if (task.problem) task.exclusion = { reason: task.problem, action: 'Requalifier le ticket.' };
    if (task.hold) task.exclusion.reason += ` · ${task.hold}`;
  }
  return { lot: recommendLot(all, 2), tasks: all };
}

function markdown(task) {
  const { title, criteria, url, decisions, hold } = task;
  const fields = {
    id: task.id,
    title: JSON.stringify(title),
    phase: task.phase,
    lane: task.lane,
    criticite: task.criticite,
    effort: task.effort,
    status: task.status,
    owner: task.owner,
    depends_on: JSON.stringify(task.depends_on),
    touches: JSON.stringify(task.plannedTouches ?? task.touches),
    sources: JSON.stringify(task.sourcesRaw ?? []),
    branch: task.branch ?? '',
    pr: task.pr ?? '',
  };
  const header = Object.entries(fields)
    .map(([key, value]) => `${key}: ${value}`.trimEnd())
    .join('\n');
  const body =
    task.body ??
    `
## Contexte

[Ticket d’origine](${url})

## Problème constaté

${title}

## Ce qu'il faut faire

Voir les critères ci-dessous et le ticket d’origine.

## Critères d'acceptation

${checklist(criteria)}

## Tests à ajouter ou adapter

Vérifier chaque critère avant la reprise.

## Points d'attention

${hold ?? 'Relire le triage avec le coordinateur.'}

## Journal
`;
  const links = [url, ...decisions]
    .map((link, index) => `[${index ? `Décision ${index}` : 'Issue'}](${link})`)
    .join(' · ');
  const journal = `- Repli depuis ${links}${hold ? ` · ${hold}` : ''}`;
  const content = body.trimEnd();
  return `---\n${header}\n---\n${content}${content.endsWith(journal) ? '' : `\n\n${journal}`}\n`;
}

export function exportCards({ tasks }) {
  if (tasks.some((t) => t.problem)) throw new Error('Requalifier les tickets avant tout export');
  return tasks.filter((t) => t.url).map((t) => ({ id: t.id, markdown: markdown(t) }));
}

if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({
      options: { plan: { type: 'boolean' }, export: { type: 'boolean' } },
      allowPositionals: true,
    });
    if (positionals.length !== 1)
      throw new Error('Usage: issues.mjs snapshot.json [--plan] [--export]');
    const snapshot = JSON.parse(readFileSync(positionals[0], 'utf8'));
    const result = simulate(snapshot, values.plan ? loadPlan() : undefined);
    const tasks = result.tasks.map(({ id, url, decisions, effStatus, exclusion, pr }) => ({
      id,
      url,
      decisions,
      status: effStatus,
      pr,
      exclusion,
    }));
    console.log(
      JSON.stringify(values.export ? exportCards(result) : { lot: result.lot, tasks }, null, 2),
    );
  } catch (error) {
    console.error(JSON.stringify({ error: error.message }));
    process.exitCode = 1;
  }
}
