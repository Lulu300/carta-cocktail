---
id: C-104
title: "Séparer les règles de collecte des références d’une recette importée"
phase: C
lane: backend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: []
touches: [backend/src/services/cocktail/importReferences.ts, backend/src/services/cocktail/importReferences.test.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/services/cocktail/cocktailImport.test.ts]
sources: ["14-audit.md §Mesures"]
branch: feature/C-104-recipe-import-references
pr: 424
---

## Contexte

La collecte des références suit trois types de source. Les préférences et variantes de noms doivent retrouver la bonne ligne après résolution.

## Problème constaté

`addSource` est passée de 13 à 16. Les tests repérés portent sur le parcours global, suffisamment loin du calcul pour compliquer le diagnostic.

## Ce qu'il faut faire

Caractériser directement la collecte puis isoler les branches dont les règles divergent. Garder les clés et l’ordre des mentions communs. Comparer les scores avant et après au regard du risque de mauvaise association.

## Critères d'acceptation

- [x] Les références et leurs clés sont inchangées pour chaque source, y compris les préférences répétées.
- [x] Les divergences de casse, de traduction ou de facteur restent signalées selon les règles actuelles, sans double traitement. Les dépassements conservés sont justifiés.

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

- 2026-12-25 — **Tests reproductibles.** `0c8e7f89` ajoute seulement les tests sur la base `396d79ed`. `39eb7f4d` applique la refactorisation. Dans `backend/` après `npm ci`, lancer `npm test -- src/services/cocktail/importReferences.test.ts src/services/cocktail/cocktailImport.test.ts src/services/cocktail/cocktailImportQueries.test.ts` sur chaque révision. Les contrôles SQLite couvrent les clés de l’aperçu, le refus et l’annulation des écritures en cas de doublon, puis les identifiants et l’ordre des préférences enregistrées. Les collisions de facteurs entre graphies sont refusées à l’aperçu comme à la confirmation.
- 2026-12-25 — **Sonde locale hors suite.** Générateur pseudo-aléatoire de graine 104, avec 0, 1, 2, 4, 7 ou 10 lignes par recette et jusqu’à trois préférences par ligne. Variations de casse, de forme Unicode, de positions, de détails absents ou vides et de facteurs. Après lecture par `ImportRecipeV1`, chaque collecteur reçoit une copie distincte. Comparaison stricte en profondeur des sorties après transformation des tables `Map` en tableaux d’entrées ordonnées. Sur 10 000 recettes, 13 284 lignes bouteille, 13 260 catégorie et 13 316 ingrédient, aucun écart. Cet échantillon de fichiers valides ne teste ni le stock ni les écritures.
- 2026-12-25 — **Périmètre des mesures.** Pour chaque fonction, de sa déclaration à son accolade finale incluse, hors commentaire initial. L’audit applique `decision` de `scripts/quality/inspect.mjs` (TypeScript 6.0.3). La règle classique `complexity` d’ESLint 10.16.0 a été relevée sur le même texte avec un seuil de rapport à zéro, sans changement de configuration du dépôt. Les fonctions imbriquées ont leur propre score. Le tableau passe de quatre à cinq fonctions, le fichier de 25 à 26. Sur ces deux périmètres, la fonction la plus longue passe de 53 à 37 lignes. Le score maximal passe de 16 à 8 pour l’audit et de 27 à 8 pour ESLint. La règle commune de catégorie remplace les valeurs par défaut répétées. La boucle ne vérifie plus une seconde fois la source pour lire les préférences. Le rapport `node scripts/quality/report.mjs 396d79ed` sur `39eb7f4d` passe de 93 à 92 constats en production, sans nouveau constat sur les trois périmètres.
- 2026-12-25 — [PR #424](https://github.com/Lulu300/carta-cocktail/pull/424). Ciblé réussi sur `39eb7f4da8c5f6c71b749e691fc20a19d2784b42`, base `396d79ed240fcabc7a594c1e85a99d20f47602c1`, arbre propre. Les 24 commandes passent, dont 434 tests Node, 2 578 tests backend, les deux passages Smoke et les 45 tests Playwright, sans test ignoré. Mesure backend distincte avant commit sur ce code, hors ciblé, avec 99,70 % des lignes, 96,48 % des branches, 99,54 % des fonctions, 99,18 % des instructions et 23 lignes modifiées couvertes sur 23.
- 2026-12-25 — Un seul lancement par profil. Chromium (31 tests, dont les deux parcours d’import de recettes) consomme 501 requêtes sur 600, dont 499 avec réponse et 2 sans réponse après transmission, soit 99 places au pire. Pixel 7 (14 tests) consomme 201 requêtes sur 600, toutes avec réponse, soit 399 places. Aucun 429 ni écart de comptage. Marge Chromium sous les 100 visées pour ajouter un parcours, suivie par D-83 dans la PR #422. Aucun parcours ajouté, aucune relance.
- 2026-12-25 — Aucun changement de contrat, de schéma ni d’action à prévoir à la mise à niveau. Le bilan complet sur la base actualisée sera porté dans la PR.
- 2026-12-25 — **Limite de la preuve initiale.** Le journal brut des 138 tests avant extraction n’a pas été conservé. Le premier résultat est un relevé de l’auteur, reproductible sur le commit des tests seuls. Les journaux des ciblés attestent les exécutions après extraction. La sonde des 10 000 recettes compare uniquement les sorties de `collectImportReferences`. La comparaison aperçu et confirmation relève des tests SQLite.
- 2026-12-25 — Intégration de `develop` à `0af5664c081edb002ee40cbee4728434e10f2009` après les PR #422 et #423. Fusion locale sans conflit, diff de C-104 identique octet pour octet. Ciblé réussi sur `368ed131189a3ef00bb4a2c8dc454bdd00b1adba`, arbre propre. Les 24 commandes passent, dont 465 tests Node, 2 587 tests backend, les deux passages Smoke et les 45 tests Playwright, sans test ignoré.
- 2026-12-25 — Quotas de ce ciblé sur une fenêtre par profil. Chromium (31 tests) utilise 499 requêtes sur 600, dont 140 du client API et 359 du navigateur, avec 101 places libres. Pixel 7 (14 tests) en utilise 199, dont 80 du client API et 119 du navigateur, avec 401 places libres. Aucun 429, aucune requête sans réponse ni incohérence. Aucun parcours modifié ou relancé. Le suivi de la marge reste dans [D-83](D-83-e2e-api-headroom.md). Le contrôle complet et la nouvelle relecture portent sur la tête qui inclut cette clôture.
