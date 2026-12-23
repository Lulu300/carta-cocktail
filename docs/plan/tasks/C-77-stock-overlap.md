---
id: C-77
title: "Cumuler les volumes demandés sur une bouteille et sa catégorie"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [C-75]
touches: [backend/src/services/availabilityService.ts, backend/src/routes/availability.test.ts, backend/src/routes/public.test.ts, docs/plan/README.md, docs/agents/backend.md, e2e/tests/availability-warnings.spec.ts]
sources: ["11-fiabilite.md §Q5"]
branch: feature/C-77-stock-overlap
pr: 411
---

## Contexte

La décision C-08 acceptait une approximation lorsque la même réserve alimente une bouteille nommée et une ligne générique. Le code l’appliquait encore sur `5d976fbe`, avant cette fiche. Le propriétaire l’a révisée le 23 décembre 2026.

## Problème constaté

Sur `5d976fbe`, une bouteille seule de 50 ml restants satisfaisait à tort 30 ml directs et 30 ml de sa catégorie. La carte annonçait un verre.

## Décision du propriétaire du 23 décembre 2026

Le calcul cumule les besoins de la bouteille nommée et ceux de sa catégorie. Une autre bouteille ne remplace que ce que la recette autorise. Le même volume n’est pas compté deux fois.

Pour une recette qui demande 30 ml d’une bouteille nommée et 30 ml de sa catégorie, avec cette seule bouteille en réserve, 50 ml donnent zéro verre, 60 ml en donnent un et 120 ml en donnent deux.

Cette règle évite d’annoncer un verre alors qu’il manque 10 ml. Elle ne vaut accord ni pour la simulation de [F-27](F-27-evening-simulation.md), ni pour les débits de stock étudiés de F-28 à F-30.

## Ce qu'il faut faire

1. Garder la limite de chaque bouteille nommée, égale à son volume restant divisé par la somme de ses demandes directes.
2. Ajouter pour chaque catégorie demandée une limite égale au volume restant de toutes ses bouteilles, divisé par la somme des demandes génériques et des demandes directes sur ses bouteilles.
3. Retenir la plus petite limite, arrondie à l’entier inférieur avec la tolérance de calcul actuelle.
4. Garder ce calcul dans la fonction partagée par l’administration et le public.
5. Remplacer la mention de l’approximation dans le commentaire du code et inscrire la règle révisée dans le [tableau des décisions](../README.md#décisions-validées).

## Critères d'acceptation

- [x] Dans l’exemple de la décision, 50, 60 et 120 ml permettent respectivement zéro, un et deux verres.
  - Preuve : `availabilityService.test.ts` teste ces trois volumes et 119 ml, `availability.test.ts` les trois volumes par les routes. Sur `557587d8` avec le service de `5d976fbe`, 15 tests échouent, dont ces trois cas.
- [x] Une seconde bouteille de la catégorie compense la demande générique, jamais celle de la bouteille nommée. Avec 30 ml dans chacune, l’exemple donne un verre. Avec 20 ml dans la bouteille nommée et 700 ml dans l’autre, il en donne zéro.
  - Preuve : les deux cas sont testés dans le service et par les routes. Ils passaient déjà avec l’ancien service. Une mutation les vérifie donc à part : sur `557587d8`, retirer la limite de la bouteille nommée fait échouer cinq tests, dont 20 + 700 ml. Elle n’a pas été rejouée depuis, et le service n’a pas changé.
- [x] Le volume d’une bouteille n’est pas compté deux fois, même si la recette nomme plusieurs bouteilles de la catégorie.
  - Preuve : `availabilityService.test.ts` nomme deux bouteilles de la catégorie, avec et sans troisième bouteille, et répète des lignes. Limite : ces recettes sont testées dans le service, pas par les routes.
- [x] L’administration et la carte publique appliquent le même résultat.
  - Preuve : `availability.test.ts` compare six réserves entre les deux routes admin, la carte et la fiche publiques, pour un invité et pour l’aperçu admin. `public.test.ts` passe de 50 à 60 ml. Limite : les pénuries et les outils MCP utilisent la même fonction, sans test propre à cette règle.
- [x] Les unités non mesurées, les préférences et les lignes sans source gardent leurs règles actuelles.
  - Preuve : `availabilityService.test.ts` combine chacune avec une bouteille nommée et sa catégorie. Les tests antérieurs passent. Deux seulement ont changé, pour leur total de verres (70 devenu 35).
- [x] Le tableau des décisions du plan et le commentaire du code décrivent la règle révisée.
  - Preuve : ligne « Bouteille nommée et sa catégorie » du [tableau](../README.md#décisions-validées), commentaire de `computeResourceUsages` et `docs/agents/backend.md`.

## Tests à ajouter ou adapter

Tester les lignes répétées, les fractions, les unités non mesurées, les préférences, une seconde bouteille et plusieurs bouteilles nommées de la même catégorie. Comparer les résultats de l’administration et du public. Adapter les tests qui fixent l’approximation de C-08.

## Points d'attention

- Ne réviser que l’approximation de C-08. Toutes les bouteilles de la catégorie comptent encore, préférées ou non, et les préférées ne limitent pas les verres.
- Quand le cumul donne zéro verre, le détail doit montrer au moins une ligne en manque. Il ne doit pas annoncer toutes les lignes disponibles.
- Des cocktails annoncés disponibles avant cette fiche peuvent devenir indisponibles. L’indiquer dans une ligne « Notes de version » au Journal.
- Ne commencer ni la simulation de F-27, ni un débit de stock. Ces fiches gardent leurs propres décisions.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
- 2026-12-23 — Le propriétaire a accepté de réviser l’approximation de C-08. Les besoins de la bouteille nommée et de sa catégorie sont cumulés, sans compter deux fois le même volume, et seul ce que la recette autorise peut être remplacé. Pour 30 ml nommés et 30 ml de la catégorie, 50 ml donnent zéro verre, 60 ml un et 120 ml deux. Cet accord ne couvre ni F-27, ni les débits de stock. Le titre ne parle plus d’arbitrage. L’attente est levée et le prérequis C-75 est terminé. La fiche passe à `todo` et `agent`. Aucun code n’est modifié.
- 2026-12-23 — Phase légère. `computeResourceUsages` additionne d’abord les demandes par ressource. Une catégorie demandée ajoute ensuite les demandes directes sur ses propres bouteilles, une fois par bouteille. La limite de chaque bouteille nommée ne change pas, ni les réponses, ni les requêtes. Seule une ligne de catégorie mesurée crée la limite de catégorie. Une ligne sans unité mesurée, orpheline ou d’une autre catégorie n’ajoute rien.
- 2026-12-23 — Détail à zéro verre. À 50 ml, la ligne de catégorie passe en manque avec `notEnough`, affiché « moins d’une dose en stock : réapprovisionnez ». À 20 + 700 ml, c’est la ligne de la bouteille nommée. Les comptes par ligne restent ceux de leur ressource. À 50 ml, la bouteille nommée garde donc son alerte de stock faible à une dose, à côté de la catégorie en manque et du cocktail indisponible. Autre effet de la règle : avec 20 ml dans la bouteille nommée et 35 ml dans l’autre, les deux lignes sont en manque, car 55 ml ne couvrent pas 60 ml.
- 2026-12-23 — Ajout à `touches` : `docs/agents/backend.md`, qui décrit la règle de calcul pour les agents. `availabilityService.test.ts` est le test associé du service. Deux de ses tests fixaient l’approximation de C-08 à 70 verres, ils attendent maintenant 35.
- 2026-12-23 — Constat sur `98a7bc3f`, corrigé depuis. À faire en phase finale : adapter `e2e/tests/availability-warnings.spec.ts`. Sa recette prend 4 cl de quatre rhums et 6 cl de leur catégorie, soit 220 ml pour 182 ml restants. L’ancien calcul affichait trois doses pour la catégorie, le nouveau la met en manque et le parcours échoue. E-94 (PR 409) modifie ce fichier, il n’est donc pas touché à ce stade. Correction calculée avec le service, sans requête en plus : 1 cl au lieu de 4 pour `emptyRum` et `oldRum`, puis `servingsLeft(1)` au lieu de `servingsLeft(3)` pour `rums`. Les autres alertes restent identiques. L’E2E de la PR reste rouge jusque-là. Cette proposition est écartée. L’entrée « Correction du parcours » ci-dessous la remplace par une recette à 180 ml.
- 2026-12-23 — CI de `98a7bc3f`, au premier essai. Backend réussi avec 2 556 tests, 99,69 % des lignes et 15 lignes modifiées couvertes sur 15. L’E2E échoue sur `availability-warnings.spec.ts` seul, où le « +1 more » du stock faible manque (run 51309515480). Les 29 autres parcours Chromium et les 14 parcours Pixel 7 passent.
- 2026-12-23 — Correction du parcours, demandée par la relecture intermédiaire. La proposition à 1 cl aurait donné une dose à `whiteRum` et à `rums`. Le formulaire liste toutes les alertes et le parcours y cherche chaque texte, qui doit donc être unique. `whiteRum` passe à 2 cl et la ligne de catégorie à 4 cl, les trois autres rhums restent à 4 cl. Un verre prend 180 ml sur 182 ml. Les alertes attendues sont 3 doses pour `whiteRum`, 2 pour `amberRum` et 1 pour `rums`. Aucune assertion de E-94 n’est retirée et aucune requête n’est ajoutée. Le fichier entre dans `touches`, car sa recette dépendait de l’ancienne règle.
- 2026-12-23 — `develop` à `c4235974` (E-94) intégré par le commit de fusion `ec266ddb`, sans conflit. Tests ajoutés pour 20 + 35 ml, où les deux lignes manquent, et pour l’alerte à une dose de la bouteille nommée à 50 ml. Aucun changement de règle.
- 2026-12-23 — Sur le jeu de données de `scripts/performance`, le nombre de recettes réalisables ne change pas (7 sur 10, 42 sur 60, 85 sur 120). Certaines comptent moins de verres.
- 2026-12-23 — Notes de version : une recette qui demande une bouteille précise et la catégorie de cette bouteille cumule maintenant les deux besoins. Un cocktail annoncé disponible peut devenir indisponible, ou afficher moins de doses, si la réserve ne couvre pas la somme. Exemple : 30 ml d’un rhum précis et 30 ml de rhum, avec 50 ml de ce seul rhum, donnent zéro verre au lieu d’un. Aucune action requise, `breaking: false`, pas de migration.
- 2026-12-23 — Contrôles légers en local sur `36e97d11`, base `c4235974`, Node 26.15.0. 451 tests backend dans neuf fichiers choisis, lint du backend, format et types du backend et de `e2e`, plan et guides. Aucun navigateur ni conteneur.
- 2026-12-23 — CI de `36e97d11`, au premier essai (E2E, run 51320454239). Tout passe, dont l’E2E qui échouait sur `98a7bc3f`. 2 558 tests backend, 99,69 % des lignes et 15 lignes modifiées couvertes sur 15, 2 329 tests frontend. 30 parcours Chromium avec 488 requêtes, dont deux sans réponse et comptées, et 14 parcours Pixel 7 avec 202 requêtes.
- 2026-12-23 — `verify.mjs C-77 --targeted` réussi en local sur `36e97d11`, lancé une seule fois. 24 commandes sur 24, 2 558 tests backend et 384 tests Node, aucun ignoré, et le Smoke. 30 parcours Chromium avec 489 requêtes et 14 parcours Pixel 7 avec 200, au total comme au pic, toutes avec une réponse et aucune 429. `availability-warnings.spec.ts` réussit avec ses 38 requêtes. Il ne tourne que dans Chromium.
- 2026-12-23 — Limites du ciblé. Il ne couvre ni l’audit, le build, les budgets et la couverture du backend, ni le paquet frontend, ni les images multiplateformes. Le seul chemin hors `touches` est `availabilityService.test.ts`, test associé du service. Chromium reste à 11 requêtes du plafond de 500 fixé par le projet, pour un quota de 600. Cette fiche n’ajoute aucune requête.
- 2026-12-23 — Critères cochés, fiche terminée. `verify.mjs C-77 --full` et la relecture indépendante restent à faire sur ce commit. Leur bilan sera consigné dans la PR.
