---
id: D-64
title: "Valider les workflows, les scripts shell et les notes avant le tag"
phase: D
lane: ci
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [D-54]
touches: [.github/workflows/ci.yml, .github/workflows/release.yml, .github/scripts/, scripts/smoke/, scripts/upgrade-test/]
sources: ["10-workflow.md §Outillage"]
branch:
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
