---
id: D-64
title: "Valider les workflows, les scripts shell et les notes avant le tag"
phase: D
lane: ci
criticite: basse
effort: M
status: done
owner: agent
depends_on: [D-54]
touches: [.github/workflows/ci.yml, .github/workflows/release.yml, .github/scripts/, scripts/smoke/, scripts/upgrade-test/, .github/workflows/workflow-lint.yml, README.md, docs/plan/tasks/D-72-closing-front-matter-delimiter.md]
sources: ["10-workflow.md §Outillage"]
branch: chore/D-64-workflow-release-validation
pr: 386
---

## Contexte

Les notes servent à la publication et au guide de mise à jour intégré. Le workflow de release les contrôle lors du tag.

## Problème constaté

Une erreur de format peut remonter tard et les changements de scripts échappent au lint des paquets TypeScript.

## Ce qu'il faut faire

1. Partager la validation des notes entre les PR qui les modifient et le contrôle obligatoire du tag. Conserver la règle des notes de préversion et les contraintes de version, type, fins de ligne et actions requises.
2. Vérifier les workflows et scripts shell modifiés avec actionlint et ShellCheck ou des outils équivalents épinglés. Rapporter séparément les écarts historiques.

## Critères d'acceptation

- [x] Une note invalide est détectée avant publication. Le tag conserve les mêmes motifs de refus.
- [x] Le contrôle indique le fichier et la règle concernés. Les nouveaux diagnostics de style sont informatifs pendant le pilote.

## Tests à ajouter ou adapter

Tester des notes valides, le repli de la préversion, une version erronée, des fins de ligne CRLF et une action sans date relative. Vérifier sur exemples temporaires un workflow et un script invalides.

## Points d'attention

Aucun tag jetable, aucune diffusion et aucune modification de notes publiées. Préserver les conditions d’exécution des contrôles obligatoires.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-22 · Validation des notes sortie de `release.yml` vers `.github/scripts/release-notes.mjs`, appelée par le tag et par une étape de `Backend` sur les PR. Chaque refus nomme le fichier et la règle. yq reste celui de l’image du runner, comme avant. L’ancienne étape et le script donnent la même décision et le même chemin sur 41 cas temporaires. Les 20 notes publiées restent valides et inchangées.
- 2026-12-22 · Sur une PR seulement, un nom de fichier qu’aucun tag ne lirait (`v1.24.md`, `1.24.0.md`) est aussi refusé.
- 2026-12-22 · actionlint 1.7.12 et ShellCheck 0.12.0, épinglés par somme SHA-256, comparent la tête de la PR à sa base de fusion. Une erreur nouvelle fait échouer ce contrôle, non requis. Le style nouveau et les écarts historiques sont listés à part. Les fichiers contrôlés ne sont jamais exécutés.
- 2026-12-22 · Écarts historiques, laissés en l’état : `vulnerability-alerts` dans `security.yml:49`, portée absente de la liste d’actionlint 1.7.12, et deux SC2012 dans `backend/docker-entrypoint.sh`.
- 2026-12-22 · Extension de `touches`. `workflow-lint.yml` : `ci.yml` est appelé par la release, un job réservé aux PR et ses téléchargements n’ont pas à peser sur un tag. `README.md` : il décrit les contrôles de la CI et la préparation des notes. Aucun changement nécessaire dans `scripts/smoke/` ni `scripts/upgrade-test/`.
- 2026-12-22 · Constat hors périmètre, confié à D-72 (fiche ajoutée à `touches`) : le tag accepte, avant comme après D-64, un en-tête dont la ligne de fermeture manque ou est mal écrite, par exemple `---` suivi d’une espace, même avec un texte ordinaire ensuite. La release perd alors tout ou partie du texte rédigé, mais garde ses sections automatiques « Pull requests » et « Docker images ». Le plus souvent, le guide intégré ignore la note. D-64 n’ajoute pas ce motif de refus.
- 2026-12-22 · Relecture de `7b56162c`, modifications demandées. `changed` lit aussi les notes jamais ajoutées à Git et non ignorées, sans toucher à l’index. Une note créée depuis le modèle échoue donc avant `git add` comme après. La CI n’était pas concernée.
- 2026-12-22 · Dans un job, le rapport du lint va seulement dans le résumé et le journal ne reçoit que les annotations échappées. Un nom ou un message qui contient `::commande::` ou `##[commande]` ne peut plus y former une commande du runner. En local, le rapport reste affiché tel quel. `repository-fixture.mjs` déclenche aussi le lint.
- 2026-12-22 · Limite du lint : pour un bloc `run: |`, actionlint ne donne que cette première ligne. Si un diagnostic disparaît d’un bloc et que le même apparaît dans un autre bloc du fichier au début identique, il est classé dans l’existant, même s’il s’agit d’une erreur. À observer pendant le pilote.
- 2026-12-22 · Seconde relecture, sur `8c6ea4b1` : code approuvé sur le fond, une réserve sur les tableaux de D-72, corrigée dans cette branche. Aucun motif de refus ajouté dans D-64.
- 2026-12-22 · Fusion de `develop` (`75682280`) sans conflit. `--targeted` réussi sur cette base, 126 tests de scripts sans cas ignoré avec yq 4.55.1, actionlint 1.7.12 et ShellCheck 0.12.0. Parité avec l’ancienne étape du tag sur 41 cas, 20 notes publiées valides et inchangées. Critères cochés. Le bilan de `--full` sur le commit de clôture est consigné dans la PR #386.
- 2026-12-22 · Limite : le job `verify` de `release.yml` n’a pas été exécuté en réel, faute de tag. Le premier tag autorisé par l’humain le fera. Le contrôle du lint reste facultatif.
