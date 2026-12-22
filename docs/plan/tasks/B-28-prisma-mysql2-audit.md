---
id: B-28
title: "Avis high mysql2 sous la CLI Prisma : surcharge ciblée en attendant une version de Prisma corrigée"
phase: B
lane: deps
criticite: haute
effort: S
status: done
owner: agent
depends_on: [B-16, B-24]
touches: [backend/package.json, backend/package-lock.json, docs/plan/tasks/D-70-mysql2-override-watch.md]
sources: []
branch: chore/B-28-prisma-mysql2-audit
pr: "#370"
---

## Contexte

L'étape « Audit production dependencies » du job Backend de `.github/workflows/ci.yml` lance `npm audit --omit=dev --audit-level=high` dans `backend/`. Le job Backend est un check requis : quand il échoue, aucune PR ne peut fusionner. B-19 puis B-24 ont déjà débloqué cette étape. B-16 avait retiré une première surcharge `mysql2`, devenue inutile avec Prisma 7.10.1.

## Problème constaté

L'avis GHSA-f763-mv98-7rv9 (`high`, publié le 2026-12-21) vise `mysql2` ≤ 3.24.6 et donne 3.25.0 comme première version corrigée. `prisma` 7.10.1, dépendance d'exécution, épingle `mysql2` 3.24.4 en version exacte. Le lockfile de `develop` (280a44d2) échoue donc à l'audit, et avec lui le job Backend des PR #367, #368 et #369, sans lien avec leur contenu.

- Aucune version stable de Prisma ne corrige : 7.10.1 est la dernière stable (dist-tag `prev`), `latest` pointe sur une pré-version (`8.0.0-rc.45`). `npm audit fix --force` propose de descendre `prisma` en 6.19.3 : à refuser.
- L'application utilise SQLite et ne charge jamais `mysql2`. L'image de production ne le contient pas : `backend/Dockerfile` coupe l'arête `prisma:mysql2` (D-30).

## Ce qu'il faut faire

1. Confirmer le blocage avec `npm audit --omit=dev --audit-level=high` sur le lockfile de `develop`.
2. Ajouter à `overrides` de `backend/package.json` une entrée limitée à cette dépendance de Prisma, `"prisma": { "mysql2": "^3.25.0" }`, puis `npm install`. Le lockfile ne doit changer que `mysql2` et ses propres dépendances.
3. Vérifier `npm ci`, `npm ls mysql2`, les audits complet et de production avant et après.
4. Vérifier la CLI Prisma : `validate`, `generate`, `migrate deploy` et `migrate status` sur une base jetable, `npm run db:check`.
5. Vérifier que les coupes de `backend/Dockerfile` s'appliquent toujours et que l'image ne contient pas `mysql2`.

## Critères d'acceptation

- [x] `npm audit --omit=dev --audit-level=high` backend sort en 0, seuil et `ci.yml` inchangés.
- [x] `npm ls mysql2` : une seule version ≥ 3.25.0, sous `prisma`, aucun `invalid`.
- [x] Le lockfile ne change que `mysql2` et ses propres dépendances ; Prisma reste en 7.10.1.
- [x] CLI Prisma : `validate`, `generate`, `migrate deploy`, `migrate status` et `db:check` passent.
- [x] Image backend : construite avec les mêmes coupes, sans `mysql2`, contrôle `prisma --version` sans réseau passé.
- [x] Lint, format, types, build et tests passent ; condition de retrait de la surcharge notée ici.

## Tests à ajouter ou adapter

Aucun : aucune ligne de code ne change. L'étape d'audit de la CI garde la régression, le job « Docker build (backend) » et le Smoke couvrent la CLI Prisma et les migrations au démarrage.

## Points d'attention

- **Retrait de la surcharge.** Dès qu'une version **stable** de Prisma demande `mysql2` ≥ 3.25.0 ou n'en dépend plus : `npm view prisma dist-tags` pour trouver la stable, puis `npm view prisma@<version stable> dependencies.mysql2`. Dans la PR qui monte Prisma, retirer l'entrée `"prisma"` de `overrides`, lancer `npm install`, puis vérifier `npm ls mysql2` (≥ 3.25.0 ou absent, aucun `invalid`) et `npm audit --omit=dev --audit-level=high` à 0. Si `mysql2` disparaît de l'arbre, retirer aussi la coupe `prisma:mysql2` de `backend/Dockerfile`, sinon le build s'arrête. Ne pas passer sur une pré-version de Prisma pour retirer la surcharge.
- **Montée de Prisma sans retrait.** La surcharge resterait active et imposerait `mysql2` 3.x même si Prisma demandait une 4.x : réévaluer l'entrée à chaque montée de Prisma, comme celle de `@prisma/config` (B-24).
- **Seuil protégé.** Ne pas baisser le seuil de l'audit, ne pas ignorer l'avis, ne pas modifier `ci.yml`, pas de `npm audit fix --force`.
- Une seule tâche à la fois sur `backend/package-lock.json` : la PR groupée Dependabot #365 touche les mêmes fichiers et devra être rebasée après la fusion.

## Journal

- 2026-12-22 : tâche créée à la demande du coordinateur du lot 5, à fusionner avant les PR fonctionnelles que l'audit bloque.
- 2026-12-22 : PR #370. Blocage confirmé sur le lockfile de `develop` (280a44d2), Node 26.13.0, npm 11.20.0. Surcharge `"prisma": { "mysql2": "^3.25.0" }` ajoutée. Dans le lockfile, `mysql2` passe de 3.24.4 à 3.27.0 et remonte à la racine de `node_modules`, `sql-escaper` passe de 1.5.2 à 1.10.5 et `named-placeholders` disparaît, car `mysql2` ne le demande plus. Rien d'autre ne change.
- 2026-12-22 : les deux audits donnent des résultats différents. **Production** (`npm audit --omit=dev --audit-level=high`, l'étape de la CI) : code 1 avec 2 `high` et 1 `moderate` avant, code 0 avec 0 `high` et 1 `moderate` après. **Complet** (`npm audit`, sans seuil) : code 1 avec 2 `high` et 1 `moderate` avant, code 1 avec 0 `high` et 1 `moderate` après. Risque résiduel : `semver` 7.8.5 (GHSA-rfgr-cjwv-66j6, `moderate`), déjà présent sur `develop`, sous le seuil et hors périmètre. La PR #365 le monte en 7.8.6.
- 2026-12-22 : `npm ci` et `npm ls --all` passent sans `invalid`. Sur une base jetable, `prisma validate`, `generate`, `migrate deploy` (10 migrations, puis une seconde fois) et `migrate status` passent, `db:check` ne trouve aucune différence. Seul Prisma Studio importe `mysql2`, à la demande. Les 17 coupes du `Dockerfile`, rejouées sur des copies des deux lockfiles, gardent exactement les mêmes paquets. La CI du commit 8e617118 est verte : audit, tests backend (89 fichiers), Smoke, E2E, et les builds amd64 et arm64 retirent `mysql2` puis passent `prisma --version` sans réseau.
- 2026-12-22 : `verify.mjs B-28 --targeted` a échoué en local sur 8e617118, avec 2 328 tests backend réussis sur 2 329. L'échec est celui que suit [C-80](C-80-sandbox-time-test.md) : `sandbox.test.ts` reçoit `wallTime` au lieu de `cpuTime`. Rejoué seul, ce cas passe 4 fois sur 4 avec le lockfile de `develop` et 4 fois sur 4 avec celui de cette branche. Ces essais n'ont donc pas reproduit l'échec ; la PR #369 l'a observé sur `develop`, sans la surcharge, et le corrige. Aucun test ni seuil modifié ici.
- 2026-12-22 : ajout de la fiche [D-70](D-70-mysql2-override-watch.md) à `touches` : la veille npm de D-65 ne couvre pas le retrait de cette surcharge (remarque du relecteur). La veille elle-même ne change pas dans cette PR.
- 2026-12-22 : Notes de version (Security) : l'audit des dépendances de production du backend ne signale plus `mysql2`. L'image backend ne contenait pas ce paquet et l'application ne l'utilise pas. Aucune action demandée.
