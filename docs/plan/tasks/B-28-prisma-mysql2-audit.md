---
id: B-28
title: "Avis high mysql2 sous la CLI Prisma : surcharge ciblée en attendant une version de Prisma corrigée"
phase: B
lane: deps
criticite: haute
effort: S
status: todo
owner: agent
depends_on: [B-16, B-24]
touches: [backend/package.json, backend/package-lock.json]
sources: []
branch:
pr:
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

- [ ] `npm audit --omit=dev --audit-level=high` backend sort en 0, seuil et `ci.yml` inchangés.
- [ ] `npm ls mysql2` : une seule version ≥ 3.25.0, sous `prisma`, aucun `invalid`.
- [ ] Le lockfile ne change que `mysql2` et ses propres dépendances ; Prisma reste en 7.10.1.
- [ ] CLI Prisma : `validate`, `generate`, `migrate deploy`, `migrate status` et `db:check` passent.
- [ ] Image backend : construite avec les mêmes coupes, sans `mysql2`, contrôle `prisma --version` sans réseau passé.
- [ ] Lint, format, types, build et tests passent ; condition de retrait de la surcharge notée ici.

## Tests à ajouter ou adapter

Aucun : aucune ligne de code ne change. L'étape d'audit de la CI garde la régression, le job « Docker build (backend) » et le Smoke couvrent la CLI Prisma et les migrations au démarrage.

## Points d'attention

- **Retrait de la surcharge.** Dès qu'une version **stable** de Prisma demande `mysql2` ≥ 3.25.0 ou n'en dépend plus : `npm view prisma dist-tags` pour trouver la stable, puis `npm view prisma@<version stable> dependencies.mysql2`. Dans la PR qui monte Prisma, retirer l'entrée `"prisma"` de `overrides`, lancer `npm install`, puis vérifier `npm ls mysql2` (≥ 3.25.0 ou absent, aucun `invalid`) et `npm audit --omit=dev --audit-level=high` à 0. Si `mysql2` disparaît de l'arbre, retirer aussi la coupe `prisma:mysql2` de `backend/Dockerfile`, sinon le build s'arrête. Ne pas passer sur une pré-version de Prisma pour retirer la surcharge.
- **Montée de Prisma sans retrait.** La surcharge resterait active et imposerait `mysql2` 3.x même si Prisma demandait une 4.x : réévaluer l'entrée à chaque montée de Prisma, comme celle de `@prisma/config` (B-24).
- **Seuil protégé.** Ne pas baisser le seuil de l'audit, ne pas ignorer l'avis, ne pas modifier `ci.yml`, pas de `npm audit fix --force`.
- Une seule tâche à la fois sur `backend/package-lock.json` : la PR groupée Dependabot #365 touche les mêmes fichiers et devra être rebasée après la fusion.

## Journal

- 2026-12-22 : tâche créée à la demande du coordinateur du lot 5, à fusionner avant les PR fonctionnelles que l'audit bloque.
