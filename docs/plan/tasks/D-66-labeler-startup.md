---
id: D-66
title: "Diagnostiquer l’échec au démarrage de Labeler sur les PR"
phase: D
lane: ci
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: [D-54]
touches: [.github/workflows/labeler.yml, .github/labeler.yml, scripts/workflow/labeler.test.mjs, scripts/workflow/workflow.test.mjs]
sources: []
branch: chore/D-66-labeler-startup
pr:
---

## Contexte

Le workflow facultatif Labeler classe les PR pour les notes de version à partir du nom de branche et des chemins modifiés. Les auteurs ajoutent les étiquettes à la main en attendant sa remise en service.

## Problème constaté

À l’ouverture des PR #339 à #343, GitHub signale `startup_failure` avant le lancement du premier job. Voir [une exécution en échec](https://github.com/Lulu300/carta-cocktail/actions/runs/49107966592).

## Ce qu'il faut faire

1. Identifier la cause dans les annotations et la configuration du workflow de la branche de base.
2. Corriger le dépôt si possible. Si une intervention du propriétaire est indispensable, consigner le diagnostic et bloquer la fiche.

## Critères d'acceptation

- [ ] Le diagnostic est étayé et le workflow démarre à l’ouverture ou à la réouverture d’une PR.
- [ ] Le classement ajoute les étiquettes prévues et conserve une étiquette posée à la main.
- [ ] Le workflow reste facultatif, avec les droits minimaux, sans extraire ni exécuter le contenu de la PR.

## Tests à ajouter ou adapter

Vérifier sur des exemples de branches et de chemins le classement automatique et la conservation d’une étiquette manuelle. Contrôler le résultat lors d’une ouverture de PR après intégration à la branche de base.

## Points d'attention

Ne modifier aucun réglage GitHub. Avec `pull_request_target`, seules la configuration de la branche de base et les métadonnées de la PR sont nécessaires.

## Journal

- 2026-12-13 · Échec relevé pendant le lot D-50, D-51 et D-52.
