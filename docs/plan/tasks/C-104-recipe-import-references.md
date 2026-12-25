---
id: C-104
title: "Séparer les règles de collecte des références d’une recette importée"
phase: C
lane: backend
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: []
touches: [backend/src/services/cocktail/importReferences.ts, backend/src/services/cocktail/importReferences.test.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/services/cocktail/cocktailImport.test.ts]
sources: ["14-audit.md §Mesures"]
branch:
pr:
---

## Contexte

La collecte des références suit trois types de source. Les préférences et variantes de noms doivent retrouver la bonne ligne après résolution.

## Problème constaté

`addSource` est passée de 13 à 16. Les tests repérés portent sur le parcours global, suffisamment loin du calcul pour compliquer le diagnostic.

## Ce qu'il faut faire

Caractériser directement la collecte puis isoler les branches dont les règles divergent. Garder les clés et l’ordre des mentions communs. Comparer les scores avant et après au regard du risque de mauvaise association.

## Critères d'acceptation

- [ ] Les références et leurs clés sont inchangées pour chaque source, y compris les préférences répétées.
- [ ] Les divergences de casse, de traduction ou de facteur restent signalées selon les règles actuelles, sans double traitement. Les dépassements conservés sont justifiés.

## Tests à ajouter ou adapter

Tester les trois sources, des positions non séquentielles, une bouteille identique à deux indices, deux graphies et une traduction absente. Comparer aperçu et confirmation sur le même fichier.

## Points d'attention

Respecter C-83 et C-88. Ne pas décider des collisions ou conversions encore en attente. Éviter une extraction qui ne ferait que déplacer les conditions.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Mesures).
- 2026-12-25 — Ajout de `cocktailImport.test.ts` à `touches` pour comparer les clés de l’aperçu aux choix de confirmation et aux bouteilles enregistrées sur le même fichier, dans le test SQLite existant des préférences répétées.
- 2026-12-25 — Sur `396d79ed` avant extraction puis après, 138 tests réussis dans les trois suites du service, dont sept cas directs. Pour les positions 40, 7 et 20, l’aperçu donne quatre occurrences ambiguës (`0`, `1`, `2/0`, `2/1`). La confirmation refuse la même bouteille deux fois en préférence, puis enregistre les deux préférences dans l’ordre avec deux créations distinctes. Une comparaison locale sur 10 000 recettes v1 synthétiques validées a aussi donné les mêmes références, clés et mentions dans le même ordre.
- 2026-12-25 — La boucle du fichier choisit une seule fois le traitement de chaque ligne. Seule une ligne de catégorie lit les préférences, juste après sa propre mention. La première bouteille fournit une catégorie par défaut, la dernière ligne de catégorie prime. Chaque bouteille garde le type de sa ligne. L’aperçu et la confirmation partagent toujours `addMention`, les clés et les contrôles de C-83 et C-88.
- 2026-12-25 — Mesures locales dans `importReferences.ts` (lignes de la fonction, score de [l’audit](../../agents/quality.md), score ESLint `complexity` classique). ESLint compte aussi les accès optionnels et les valeurs par défaut de déstructuration.

| Fonction | Avant | Après |
| --- | ---: | ---: |
| `addSource` | 53 / 16 / 27 | — |
| `addBottleCategory` | 15 / 3 / 3 | — |
| `addPreferredBottles` | 25 / 9 / 10 | — |
| `collectLineCategory` | — | 33 / 8 / 8 |
| `addBottle` | — | 13 / 2 / 3 |
| `addCategoryLine` | — | 30 / 6 / 6 |
| `addIngredient` | — | 10 / 4 / 5 |
| `collectImportReferences` | 36 / 5 / 5 | 37 / 7 / 7 |

Les décisions (somme des scores moins un par fonction) passent de 29 à 22 pour l’audit et de 41 à 24 pour ESLint sur ces fonctions, de 56 à 49 et de 68 à 51 sur tout le fichier. Les fonctions du tableau passent de 129 à 123 lignes, le fichier de 332 à 331. Le parcours commun et les correspondances restent ensemble pour ne pas dissocier les clés de leur usage. Le repère de 200 lignes de C-33 visait la route. Aucune fonction du fichier ne dépasse 10.
