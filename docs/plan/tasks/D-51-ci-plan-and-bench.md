---
id: D-51
title: "Exécuter les contrôles du plan et du banc dans la CI"
phase: D
lane: ci
criticite: haute
effort: S
status: done
owner: agent
depends_on: []
touches: [.github/workflows/ci.yml]
sources: ["10-workflow.md §Outillage"]
branch: chore/D-51-ci-plan-and-bench
pr: 343
---

## Contexte

Le job `Backend` exécute déjà les tests de `.github/scripts/` sous la version de Node du dépôt.

## Problème constaté

Les 7 tests du plan, les 69 tests unitaires du banc et la validation des fiches restent absents de la CI.

## Ce qu'il faut faire

1. Exécuter `node docs/plan/build.mjs --check` depuis la racine dans le job existant.
2. Lancer les tests Node des trois dossiers depuis la racine avec leurs motifs de fichiers actuels. Éviter la double exécution des scripts CI et conserver les répertoires de travail nécessaires aux commandes npm.

## Critères d'acceptation

- [x] Une PR invalide échoue dans le job `Backend` sans renommer ni supprimer les contrôles requis.
- [x] Les trois suites passent sans Docker, fixture privée ni génération de `docs/plan/index.html`. Au point de départ, elles totalisent 156 tests.

## Tests à ajouter ou adapter

Vérifier les compteurs par suite et la CI de la PR. Dans une copie temporaire, introduire une dépendance inconnue puis un test unitaire en échec et vérifier les deux codes de sortie séparément.

## Points d'attention

Ne pas figer le nombre de tests. Les essais de mise à niveau sur données privées restent distincts des tests unitaires du banc.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-13 · PR #343. Le job `Backend` valide les fiches et exécute chaque suite depuis la racine avant `npm ci`. Sous Node 26.13.1, 266 fiches valides et 156 tests réussis (80 pour les scripts CI, 7 pour le plan, 69 pour le banc). Dans une copie temporaire, une dépendance inconnue puis un test du banc en échec ont chacun renvoyé le code 1. `actionlint` a validé le workflow.
