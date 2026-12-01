---
id: D-49
title: "cross-spawn 7.1.2 : avis critique GHSA-ghv9-86vm-4v8m qui bloque l'audit de la CI"
phase: D
lane: deps
criticite: haute
effort: S
status: done
owner: agent
depends_on: []
touches: [backend/package-lock.json, frontend/package-lock.json]
sources: []
branch: chore/D-49-cross-spawn-audit
pr: 328
---

## Contexte

Le job `Backend` de la CI lance `npm audit --omit=dev --audit-level=high` avant tout le reste. Le 2026-12-01, un avis critique publié sur `cross-spawn` 7.0.0 à 7.0.6 (GHSA-ghv9-86vm-4v8m, injection de commande sous Windows avec un fichier batch) l'a fait échouer sur toutes les PR.

## Problème constaté

- `cross-spawn` 7.0.6 est dans l'arbre de production du backend, par `@modelcontextprotocol/client` (le client MCP des tests et de Code Mode). Dans le frontend, il ne vient que d'`eslint` (développement), que l'audit de la CI ignore.
- Trouvé par l'agent de E-65 : le job `Backend` de la PR #327 échouait sur cette seule étape.

## Ce qu'il faut faire

1. `npm audit fix` dans `backend/` et `frontend/` : `cross-spawn` passe de 7.0.6 à 7.1.2 dans les deux lockfiles, sans changer de `package.json`.

## Critères d'acceptation

- [x] `npm audit --omit=dev --audit-level=high` ne trouve rien dans `backend/` ni dans `frontend/`.
- [x] Seule la ligne `cross-spawn` des deux lockfiles change.

## Tests à ajouter ou adapter

- Aucun : la CI complète (audit, lint, tests, images, smoke) couvre la mise à jour.

## Points d'attention

- La PR Dependabot #326 touche aussi `backend/package-lock.json` : la seconde mergée devra être rebasée (Dependabot le fait seul).
- Le backend ne lance pas de fichier batch sous Windows : l'avis ne concerne pas l'image Docker (Linux). La mise à jour débloque surtout la CI.

## Journal

- 2026-12-01 : tâche créée et faite par l'agent de E-65, que l'audit de la CI bloquait. `cross-spawn` 7.0.6 → 7.1.2 dans les deux lockfiles.
- Notes de version : mise à jour de sécurité d'une dépendance, `breaking: false`, aucune action requise. `cross-spawn` 7.1.2 (GHSA-ghv9-86vm-4v8m, sans effet sur l'image Linux).
