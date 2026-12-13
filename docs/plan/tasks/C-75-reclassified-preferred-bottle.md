---
id: C-75
title: "Écarter les préférences étrangères à la catégorie après reclassement"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [C-71]
touches: [backend/src/services/availabilityService.ts, backend/src/services/cocktail/cocktailService.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/i18n/]
sources: ["11-fiabilite.md §Q6"]
branch:
pr:
---

## Contexte

Les bouteilles préférées sont indicatives. Toutes les bouteilles éligibles de la catégorie peuvent servir.

## Problème constaté

Après déplacement de la seule bouteille, la même ligne annonce une catégorie vide et une préférée disponible.

## Ce qu'il faut faire

Vérifier l’appartenance au calcul pour les recettes existantes et lors de l’enregistrement de nouvelles préférences. Conserver les liens historiques sans effacement implicite.

## Critères d'acceptation

- [ ] Une bouteille déplacée ne satisfait plus la préférence de son ancienne catégorie.
- [ ] Une autre bouteille de cette catégorie peut rendre le cocktail disponible sans supprimer l’avertissement.

## Tests à ajouter ou adapter

Déplacer une préférée par la route des bouteilles, avec et sans alternative. Relire le détail, la liste et la carte publique. Vérifier aussi un retour dans la catégorie.

## Points d'attention

Conserver la règle C-08. Faire valider séparément toute suppression automatique de références.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
