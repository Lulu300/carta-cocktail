---
id: C-103
title: "Isoler la transaction de confirmation des bouteilles et fiabiliser les doublons"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: []
touches: [backend/src/routes/bottles.ts, backend/src/services/bottleImport.ts, backend/src/utils/bottlesImport.ts, backend/src/routes/bottles.test.ts, backend/src/services/bottleImport.test.ts, docs/plan/tasks/D-83-e2e-api-headroom.md]
sources: ["14-audit.md §BE-06", "14-audit.md §BE-14", "14-audit.md §Mesures"]
branch: feature/C-103-bottle-import-service
pr: 422
---

## Contexte

La route de confirmation résout les catégories, applique les choix, compte les doublons, crée et synchronise les cartes en une seule transaction.

## Problème constaté

Cette logique est difficile à tester isolément. La comparaison par minuscules peut manquer deux graphies Unicode du même nom dans l’avertissement.

## Ce qu'il faut faire

Figer le comportement HTTP puis extraire la confirmation dans un service transactionnel comme pour les recettes. Séparer résolution, écriture et comptage sans fragmenter la transaction. Caractériser le doublon Unicode puis réutiliser `caseInsensitiveKey` pour la seule clé de doublon si le cas est confirmé.

## Critères d'acceptation

- [x] Les réponses, décisions de résolution et synchronisations restent identiques hors avertissement vérifié. Une erreur tardive annule toutes les créations.
- [x] Aperçu et confirmation s’accordent sur les doublons composés ou décomposés, sans fusionner les bouteilles.
- [x] La PR compare la complexité avant et après et justifie les dépassements restants.

## Tests à ajouter ou adapter

Tester directement le service et conserver les cas HTTP JSON et ZIP, correspondances manuelles, lignes écartées, doublons en stock et dans le fichier, variantes de casse et retour arrière après création de catégorie.

## Points d'attention

C-93 reste en attente sur les collisions de catégories. Ne pas modifier les clés échangées avec l’assistant ni trancher ces questions. Conserver le délai transactionnel.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-06, BE-14, Mesures).
- 2026-12-25 — Avant extraction, sur `44351d42`, 172 tests HTTP passent et les deux nouveaux cas Unicode échouent. Pour « Crème » en stock et deux exemplaires de « CRE\u0300ME » dans le fichier, puis avec les formes inversées, l’aperçu ne trouve rien et la confirmation compte zéro doublon. Avec `caseInsensitiveKey` sur le nom de bouteille dans la clé de doublon, l’aperçu retrouve la bouteille et la confirmation compte deux copies. Les graphies importées restent intactes, « Creme » reste distinct et les clés de l’assistant restent inchangées (C-93).
- 2026-12-25 — La confirmation conserve une seule transaction avec un délai maximal de 30 secondes et des lots de 500 bouteilles. Un déclencheur SQLite refuse l’inscription sur la seconde carte après celle sur la première. Le test vérifie l’annulation des inscriptions, de la bouteille, de la catégorie et du type.
- 2026-12-25 — Mesures locales avec `wc -l` et les règles ESLint `complexity` et `max-lines-per-function`. La route passe de 554 à 380 lignes et le gestionnaire de confirmation de 139 à 5. La fonction de transaction passe de 125 lignes et un score de 19 à 16 lignes et un score de 1. Le service atteint 193 lignes et un maximum de 7. Il garde ensemble les choix de catégories, le comptage sur le stock initial et les écritures atomiques. Sur la route et le service réunis, le nombre de décisions comptées par ESLint (somme des scores moins un par fonction) passe de 53 à 52. La route dépasse encore les 200 lignes de référence de C-33 car elle garde l’aperçu, l’export, les autres opérations et la documentation HTTP. Leur déplacement sortirait de cette tâche.
- 2026-12-25 — Vérification ciblée réussie sur `5e788961549288718e00895f70a70752e9a43453`, base `44351d42e957eb4a051468701be35aa418d66f92`, avec Node 26.15.0. Les 24 commandes passent, dont 413 tests de scripts et de support, 2 578 tests backend, les deux passages Smoke et les deux profils Playwright. Ce contrôle ne vaut pas vérification complète.
- 2026-12-25 — Une exécution par profil, préparation comprise, sans HTTP 429. Chromium réussit 31/31 avec 503 requêtes sur 600, dont une sans réponse, soit 97 libres contre les 100 attendues pour ajouter un parcours. Pixel 7 réussit 14/14 avec 200 sur 600, toutes avec réponse, soit 400 libres. Aucun appel aux routes d’import de bouteilles dans le relevé. Ces mesures ne déterminent ni la cause ni la fréquence de l’écart. Extension de `touches` à la fiche [D-83](D-83-e2e-api-headroom.md) à la demande du coordinateur pour suivre cette réserve séparément. Aucun parcours, seuil ou comptage modifié, aucune relance.
- 2026-12-25 — **Clôture de la fiche.** Les tests HTTP et du service couvrent les doublons en stock, les répétitions propres au fichier, les choix manuels, les lignes écartées et le retour arrière. La [PR #422](https://github.com/Lulu300/carta-cocktail/pull/422) compare les mesures et justifie les tailles. Depuis le ciblé, seules cette fiche et D-83 ont changé. La vérification complète sur la tête finale et la base actualisée, la CI et la relecture indépendante restent à consigner dans la PR. Aucune action de mise à niveau requise.
- 2026-12-25 — **Relecture de `9ce7480e`, correction demandée.** Deux tests HTTP JSON échouent sur la route et le service de cette tête, les 174 autres passent. Avec les deux catégories existantes, l’aperçu de `CRE\u0300ME` (700 ml, catégorie `X|500|Y`) signale à tort `Crème|700|X` (500 ml, catégorie `Y`). Les deux triplets produisent la clé `crème|700|x|500|y`. En présence d’un vrai doublon `Crème` dans la catégorie cible, l’aperçu donne deux résultats au lieu d’un. Dans les deux cas, la confirmation répond 201, crée une bouteille sous le nom envoyé et compte correctement zéro puis un doublon.
- 2026-12-25 — Le service sérialise désormais le triplet normalisé en tableau JSON pour conserver les limites des champs. Les deux tests passent, l’aperçu et la confirmation indiquent zéro puis un doublon. Le changement se limite à la clé interne, sans modifier la normalisation, les clés de l’assistant (C-93) ou les contrats. Sur les mêmes outils que ci-dessus, le service passe de 193 à 194 lignes avec le commentaire, la complexité de `bottleDuplicateKey` reste à 2, le maximum du service à 7 et celui de la route à 10. La route et le service totalisent toujours 52 décisions.
- 2026-12-25 — Correction locale après relecture, sans Docker. Les 381 tests ciblés, dont les contrats HTTP et OpenAPI, et les 2 580 tests backend passent. Couverture locale de 99,70 % des lignes et 96,54 % des branches, 71/71 lignes exécutables modifiées depuis `44351d42` et 1/1 depuis `9ce7480e`. Typage, lint, formatage, compilation et vérification Prisma réussis. Les preuves du ciblé précédent ne couvrent pas ce correctif. Restent le ciblé sur la base actualisée, la vérification complète et une nouvelle relecture.
- 2026-12-25 — **Clôture après correction de la collision.** Le commit `614d4a35` corrige l’avis sur `9ce7480e`. Après intégration de `develop` à `396d79ed240fcabc7a594c1e85a99d20f47602c1`, les 235 tests de route, de service et de contrats passent sur `4a7e919883569d207134dd558e172dec8790b462`, dont les deux cas avec séparateurs. La règle TypeScript de `scripts/quality/inspect.mjs` mesure la complexité de la transaction de 17 à 1 et le nombre de décisions de la route et du service de 50 à 49. ESLint mesure respectivement 19 à 1 et 53 à 52. Les deux méthodes donnent un maximum de 7 dans le service de 194 lignes et de 10 dans la route de 380 lignes. Le rapport qualité ne relève aucun nouveau constat.
- 2026-12-25 — Sur cette même paire propre, les 24 commandes du ciblé passent, dont 434 tests de scripts et de support, 2 580 tests backend et les deux passages Smoke. Chromium réussit 31/31 avec 503 requêtes sur 600 et Pixel 7 réussit 14/14 avec 202 sur 600, dont deux sans réponse sur chaque profil. Réserves de 97 et 398, sans 429 ni incohérence. Le déficit de trois requêtes sur ordinateur reste suivi par D-83. Aucune relance ni modification des parcours. Ce dernier commit ne change que le Journal. Les preuves complètes, la CI et le nouvel avis indépendant sur la tête finale sont à consigner dans la [PR #422](https://github.com/Lulu300/carta-cocktail/pull/422).
