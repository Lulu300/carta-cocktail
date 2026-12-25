---
id: D-80
title: "Reconnaître les rapporteurs Playwright dans le rapport de maintenabilité"
phase: D
lane: ci
criticite: basse
effort: S
status: todo
owner: agent
depends_on: []
touches: [scripts/quality/inspect.mjs, scripts/quality/report.test.mjs, docs/agents/quality.md]
sources: ["14-audit.md §Q6"]
branch:
pr:
---

## Contexte

Playwright charge ses rapporteurs par leur nom dans la configuration.

## Problème constaté

Le graphe des imports littéraux signale à tort `support/journeys.ts` et `support/summary.ts` comme inutilisés.

## Ce qu'il faut faire

Déclarer les deux entrées indirectes dans le périmètre e2e. Documenter les consommateurs et ne masquer aucun autre module.

## Critères d'acceptation

- [ ] Les deux faux positifs disparaissent du rapport comparatif.
- [ ] Un fichier réellement orphelin et un export inutilisé distinct restent détectés.

## Tests à ajouter ou adapter

Ajouter un dépôt synthétique avec rapporteurs configurés et fichier témoin. Exécuter les tests de qualité et comparer les constats nommément avant et après.

## Points d'attention

Ne pas imposer le total historique des alertes comme seuil. Ne retirer aucun rapporteur.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q6).
