---
id: D-64
title: "Valider les workflows, les scripts shell et les notes avant le tag"
phase: D
lane: ci
criticite: basse
effort: M
status: in-progress
owner: agent
depends_on: [D-54]
touches: [.github/workflows/ci.yml, .github/workflows/release.yml, .github/scripts/, scripts/smoke/, scripts/upgrade-test/, .github/workflows/workflow-lint.yml, README.md]
sources: ["10-workflow.md §Outillage"]
branch: chore/D-64-workflow-release-validation
pr:
---

## Contexte

Les notes servent à la publication et au guide de mise à jour intégré. Le workflow de release les contrôle lors du tag.

## Problème constaté

Une erreur de format peut remonter tard et les changements de scripts échappent au lint des paquets TypeScript.

## Ce qu'il faut faire

1. Partager la validation des notes entre les PR qui les modifient et le contrôle obligatoire du tag. Conserver la règle des notes de préversion et les contraintes de version, type, fins de ligne et actions requises.
2. Vérifier les workflows et scripts shell modifiés avec actionlint et ShellCheck ou des outils équivalents épinglés. Rapporter séparément les écarts historiques.

## Critères d'acceptation

- [ ] Une note invalide est détectée avant publication. Le tag conserve les mêmes motifs de refus.
- [ ] Le contrôle indique le fichier et la règle concernés. Les nouveaux diagnostics de style sont informatifs pendant le pilote.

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
- 2026-12-22 · Constat hors périmètre : une note sans ligne `---` de fermeture passe au tag, avant comme après, si tout le fichier est du YAML valide. La release aurait un corps vide et le guide intégré ignorerait la note. Refuser ce cas ajouterait un motif de refus, à décider séparément.
