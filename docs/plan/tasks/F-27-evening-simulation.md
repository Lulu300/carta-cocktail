---
id: F-27
title: "Simuler les besoins cumulés d’une soirée sans modifier le stock"
phase: F
lane: frontend
criticite: basse
effort: M
status: blocked
owner: mixed
depends_on: [F-23, F-24, C-77]
touches: [backend/src/services/availabilityService.ts, backend/src/routes/availability.ts, backend/src/validation/availability.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/services/api.ts, frontend/src/queries/availability.ts, frontend/src/components/admin/cocktails/, frontend/src/pages/admin/CocktailsPage.tsx, frontend/src/i18n/locales/admin/]
sources: ["13-produit.md §6 · Vérifier"]
branch:
pr:
---

## Contexte

Un organisateur doit préparer plusieurs recettes utilisant des bouteilles communes.

## Problème constaté

Chaque recette peut sembler réalisable séparément alors que leur cumul dépasse la réserve.

## Ce qu'il faut faire

Après validation du périmètre, additionner les volumes demandés sur les bouteilles nommées pour les quantités saisies. Présenter les besoins restant à vérifier et les écarts. Réutiliser les règles approuvées pour les catégories ou les signaler explicitement comme non calculées.

## Critères d'acceptation

- [ ] Avec 300 ml au total, quatre verres à 50 ml et trois à 40 ml font apparaître un manque de 20 ml.
- [ ] Aucun stock n’est écrit. Aucune ligne non résolue ne peut conduire à annoncer la soirée réalisable.

## Tests à ajouter ou adapter

Tester le chevauchement de deux recettes, les catégories, les préférences et les ingrédients non mesurés. Comparer les stocks avant et après la simulation.

## Points d'attention

Attendre la décision sur C-77 et la validation de la demande réelle. Définir les recettes et lignes prises en charge avant de commencer.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
