---
id: C-84
title: "Relire les recettes exportées avec d’anciennes traductions ou conversions"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-73]
touches: [backend/src/validation/cocktailImport.ts, backend/src/services/cocktail/cocktailExport.ts]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-73](C-73-orphan-recipe-roundtrip.md). Les schémas de réponse admettent des valeurs anciennes que les schémas de lecture refusent.

## Problème constaté

Reproduit par les routes d’export et d’aperçu sur une base de test. Le même fichier est exporté avec un 200 puis refusé par un 400 dans deux cas.

- L’unité porte une traduction dans une autre langue que `fr` ou `en`. Le refus vise `unit.nameTranslations` avec `unrecognized_keys`. Le même schéma sert aux catégories et aux ingrédients.
- L’unité a un facteur de conversion négatif, enregistré avant les contrôles actuels. Le refus vise `unit.conversionFactorToMl` avec `too_small`.

## Ce qu'il faut faire

Aligner la lecture ou l’écriture du format v1 pour ces valeurs. Conserver les fichiers existants lisibles et ne pas perdre une donnée sans le dire. Garder les contrôles stricts des formulaires.

## Critères d'acceptation

- [ ] Une recette dont une unité, une catégorie ou un ingrédient porte une traduction dans une autre langue peut être exportée puis relue.
- [ ] Un facteur de conversion négatif est corrigé ou signalé avec la ligne concernée, sans être écrit.

## Tests à ajouter ou adapter

Tester l’aller-retour export puis aperçu par les routes, avec les valeurs placées directement dans la base de test.

## Points d'attention

Ne pas élargir les langues acceptées par les formulaires.

## Journal

- 2026-12-22 — Créée pendant C-73 à partir d’un essai par les routes.
