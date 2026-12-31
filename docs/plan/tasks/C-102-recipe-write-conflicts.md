---
id: C-102
title: "Refuser le remplacement concurrent d’une recette périmée"
phase: C
lane: backend
criticite: moyenne
effort: L
status: in-progress
owner: agent
depends_on: [C-76, E-108]
touches: [backend/src/routes/cocktails.ts, backend/src/validation/cocktails.ts, backend/src/services/cocktail/cocktailService.ts, backend/src/services/cocktail/includes.ts, backend/src/services/recipeDefectsService.ts, backend/src/services/deletionService.ts, backend/prisma/schema.prisma, backend/prisma/migrations/, backend/src/contracts/frontendTypes.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, backend/src/i18n/, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/services/api.ts, frontend/src/queries/cocktails.ts, frontend/src/components/admin/cocktails/CocktailForm.tsx, frontend/src/components/admin/cocktails/CocktailEditor.tsx, frontend/src/i18n/locales/admin/, e2e/tests/recipe-conflict.spec.ts, docs/operations.md]
sources: ["14-audit.md §S3", "14-audit.md §BE-11", "14-audit.md §Accords"]
branch: feature/C-102-recipe-write-conflicts
pr:
---

## Contexte

Le propriétaire étend le principe de C-76 au remplacement d’une recette, y compris par API ou MCP.

## Problème constaté

Deux éditeurs peuvent repartir de la même lecture et le dernier remplacer les lignes du premier. Le contrôle de défauts existants lit en dehors de la transaction.

## Ce qu'il faut faire

Réutiliser le mécanisme de version retenu pour les cartes. Fournir et exiger la version lue, contrôler puis écrire atomiquement, y compris les validations de défauts et de préférences. Recenser les modifications indirectes des lignes. En cas de conflit, conserver la saisie, montrer la dernière version et proposer une reprise explicite.

## Critères d'acceptation

- [ ] Une écriture sans version ou périmée est refusée avec un message traduit, sans mutation partielle. Deux remplacements simultanés ont un seul gagnant.
- [ ] Un brouillon ne reprend pas silencieusement une version plus récente. La reprise requiert un choix et ne perd aucune modification enregistrée.
- [ ] Contrats générés, OpenAPI, MCP et documentation concordent. La PR détaille les actions de mise à jour et la rupture de contrat.

## Tests à ajouter ou adapter

Croiser deux onglets puis API et MCP, dans les deux ordres, sans version puis avec version périmée. Vérifier aussi modification indirecte, défaut préexistant ou ajouté, 400/404, nouvel essai et migration si nécessaire.

## Points d'attention

Ne pas étendre le contrat à toute écriture ciblée. Appliquer les règles `breaking: true`, « Required actions » et « Notes de version ». Si le travail dépasse trois jours, séparer la prise en charge compatible de l’exigence finale, sans casser l’éditeur intermédiaire.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (S3, BE-11, Accords).
- 2026-12-31 — Activation sur `491408ab` (#518), après contrôle par la coordination des prérequis, des points d’attention et des PR ouvertes. C-102 a seule le schéma Prisma. Travail local uniquement, sans pile, navigateur ni publication.
