---
id: E-117
title: "Rafraîchir les usages et les noms après modification du catalogue"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-110]
touches: [frontend/src/queries/invalidate.ts, frontend/src/queries/keys.ts, frontend/src/queries/cocktails.ts, frontend/src/queries/queryClient.ts, frontend/src/pages/admin/CategoriesPage.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/pages/admin/CocktailsPage.tsx, frontend/src/components/admin/ApiTokenSettings.tsx, frontend/src/components/admin/menus/AddCocktailModal.tsx, frontend/src/components/admin/menus/BottlesToAdd.tsx, frontend/src/components/admin/menus/ExcludedBottles.tsx, frontend/src/components/admin/LoadError.tsx, frontend/src/i18n/locales/admin/]
sources: ["14-audit.md §S2"]
branch:
pr:
---

## Contexte

Les dépendances entre recettes, unités, catégories et ingrédients sont réparties entre les pages et les requêtes.

## Problème constaté

Après modification, les usages ou les noms peuvent rester anciens jusqu’à la prochaine lecture. Plusieurs vues masquent aussi des données disponibles après un échec de rafraîchissement.

## Ce qu'il faut faire

Regrouper les invalidations par mutation avec `qk` et les aides existantes. Reprendre la distinction introduite par E-110 entre erreur initiale et erreur avec données. Corriger le commentaire supposant que seule l’interface écrit.

## Critères d'acceptation

- [ ] Retirer la dernière utilisation d’une unité permet de la supprimer sans attendre. Un renommage actualise les noms dans les recettes.
- [ ] Un rafraîchissement raté est signalé sans effacer les listes encore utilisables. Une première lecture ratée ne simule pas une liste vide.

## Tests à ajouter ou adapter

Tester création, modification et suppression de recette, renommages inverses et navigation immédiate. Simuler une panne avec et sans données, puis contrôler la reprise et les clés effectivement relues.

## Points d'attention

Ne pas supprimer les protections serveur contre un choix périmé. Garder le cache invité indépendant et éviter une invalidation générale.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (S2).
