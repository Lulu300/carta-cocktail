---
id: C-77
title: "Cumuler les volumes demandés sur une bouteille et sa catégorie"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [C-75]
touches: [backend/src/services/availabilityService.ts, backend/src/routes/availability.test.ts, backend/src/routes/public.test.ts, docs/plan/README.md]
sources: ["11-fiabilite.md §Q5"]
branch:
pr:
---

## Contexte

La décision C-08 acceptait une approximation lorsque la même réserve alimente une bouteille nommée et une ligne générique. Le code l’applique encore. Le propriétaire l’a révisée le 23 décembre 2026.

## Problème constaté

Une bouteille seule de 50 ml restants satisfait à tort 30 ml directs et 30 ml de sa catégorie. La carte annonce un verre.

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

- [ ] Dans l’exemple de la décision, 50, 60 et 120 ml permettent respectivement zéro, un et deux verres.
- [ ] Une seconde bouteille de la catégorie compense la demande générique, jamais celle de la bouteille nommée. Avec 30 ml dans chacune, l’exemple donne un verre. Avec 20 ml dans la bouteille nommée et 700 ml dans l’autre, il en donne zéro.
- [ ] Le volume d’une bouteille n’est pas compté deux fois, même si la recette nomme plusieurs bouteilles de la catégorie.
- [ ] L’administration et la carte publique appliquent le même résultat.
- [ ] Les unités non mesurées, les préférences et les lignes sans source gardent leurs règles actuelles.
- [ ] Le tableau des décisions du plan et le commentaire du code décrivent la règle révisée.

## Tests à ajouter ou adapter

Tester les lignes répétées, les fractions, les unités non mesurées, les préférences, une seconde bouteille et plusieurs bouteilles nommées de la même catégorie. Comparer les résultats de l’administration et du public. Adapter les tests qui fixent l’approximation de C-08.

## Points d'attention

- Ne réviser que l’approximation de C-08. Toutes les bouteilles de la catégorie comptent encore, préférées ou non, et les préférées ne limitent pas les verres.
- Quand le cumul donne zéro verre, le détail doit montrer au moins une ligne en manque. Il ne doit pas annoncer toutes les lignes disponibles.
- Des cocktails aujourd’hui annoncés disponibles peuvent devenir indisponibles. L’indiquer dans une ligne « Notes de version » au Journal.
- Ne commencer ni la simulation de F-27, ni un débit de stock. Ces fiches gardent leurs propres décisions.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
- 2026-12-23 — Le propriétaire a accepté de réviser l’approximation de C-08. Les besoins de la bouteille nommée et de sa catégorie sont cumulés, sans compter deux fois le même volume, et seul ce que la recette autorise peut être remplacé. Pour 30 ml nommés et 30 ml de la catégorie, 50 ml donnent zéro verre, 60 ml un et 120 ml deux. Cet accord ne couvre ni F-27, ni les débits de stock. Le titre ne parle plus d’arbitrage. L’attente est levée et le prérequis C-75 est terminé. La fiche passe à `todo` et `agent`. Aucun code n’est modifié.
