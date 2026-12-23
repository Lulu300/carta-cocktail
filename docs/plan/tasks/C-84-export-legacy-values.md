---
id: C-84
title: "Relire les recettes exportées avec d’anciennes traductions ou conversions"
phase: C
lane: backend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: [C-73]
touches: [backend/src/validation/cocktailImport.ts, backend/src/services/cocktail/cocktailExport.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/services/cocktail/importReferences.ts, backend/src/mcp/__snapshots__/tools.json, frontend/src/types/generated.ts, frontend/src/utils/validationMessage.test.ts, docs/agents/backend.md]
sources: []
branch: feature/C-84-export-legacy-values
pr: 400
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
- 2026-12-23 — Reproduit par les routes sur `110af1df`, avec des valeurs placées directement dans la base de test : l’export répond 200, puis l’aperçu répond 400 `unrecognized_keys` pour l’unité, la catégorie d’une ligne, la catégorie d’une bouteille et l’ingrédient.
- 2026-12-23 — Traductions : la lecture du format v1 accepte et garde toutes les langues, comme l’écriture. L’aperçu les propose, la confirmation les enregistre et un second export est identique. À la confirmation, une langue autre que `fr` ou `en` n’est acceptée que si le fichier donne ce même texte pour l’entité. Sinon la réponse est 400 et rien n’est écrit. Les formulaires et leurs routes gardent leurs limites.
- 2026-12-23 — Facteur négatif : signalé, jamais corrigé. L’aperçu et la confirmation répondaient déjà 400 avec le chemin de chaque ligne, et l’assistant affiche « Ligne 2, Facteur de conversion (ml) : valeur trop petite ». Le code ne change pas pour ce point. Des tests fixent désormais ce refus, l’absence d’écriture en base et la reprise une fois l’unité corrigée. L’export répond toujours 200 et donne la valeur enregistrée telle quelle.
- 2026-12-23 — Limite soumise au coordinateur : le fichier entier est refusé, même quand une unité de même abréviation existe déjà. Prévenir dès l’export (409, comme C-73) ou corriger le facteur dans l’assistant (comme C-72) demanderait une extension du contrat et de l’interface. Aucun de ces choix n’est fait ici.
- 2026-12-23 — Extensions de `touches` : `cocktailImport.ts` et `importReferences.ts` pour la confirmation, l’instantané MCP et les types régénérés depuis le schéma, un test du message de ligne et une phrase du guide backend. `cocktailExport.ts` n’a pas eu besoin de changer. C-86 et E-86 restent intactes.
- Notes de version : une recette exportée avec des noms traduits dans une autre langue que le français ou l’anglais peut être réimportée sans perdre ces noms. Aucune action requise, pas de `breaking: true`.
