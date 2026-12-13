---
id: C-77
title: "Arbitrer le cumul des volumes demandés sur une bouteille et sa catégorie"
phase: C
lane: backend
criticite: moyenne
effort: M
status: blocked
owner: mixed
depends_on: [C-75]
touches: [backend/src/services/availabilityService.ts, backend/src/routes/availability.test.ts, backend/src/routes/public.test.ts, docs/plan/README.md]
sources: ["11-fiabilite.md §Q5"]
branch:
pr:
---

## Contexte

La décision C-08 accepte une approximation lorsque la même réserve alimente une bouteille nommée et une ligne générique.

## Problème constaté

Une bouteille seule de 50 ml restants satisfait à tort 30 ml directs et 30 ml de sa catégorie. La carte annonce un verre.

## Ce qu'il faut faire

Faire choisir la règle. Si le cumul exact est retenu, limiter les demandes directes par bouteille et l’ensemble des demandes par catégorie. Partager le calcul entre administration et public.

## Critères d'acceptation

- [ ] La décision est datée et motivée. Avec cumul exact, 50, 60 et 120 ml permettent respectivement zéro, un et deux verres dans cet exemple.
- [ ] Une seconde bouteille ne compense que ce que la recette permet de substituer.

## Tests à ajouter ou adapter

Tester les lignes répétées, les fractions, les unités non mesurées et les préférences. Comparer les résultats administrateur, public et la simulation envisagée.

## Points d'attention

Attendre l’accord sur la révision de C-08. Si la règle actuelle est maintenue, documenter sa limite et revoir explicitement les dépendances de la simulation.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
