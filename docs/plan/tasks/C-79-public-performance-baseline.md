---
id: C-79
title: "Mesurer le coût d’une carte selon la taille de la cave et de la recette"
phase: C
lane: backend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [C-70, C-71]
touches: [scripts/performance/, backend/src/services/availabilityService.test.ts, backend/src/routes/public.test.ts]
sources: ["11-fiabilite.md §Q8"]
branch:
pr:
---

## Contexte

La même petite carte a demandé localement 4,0 ms sans stock étranger et 22,6 ms avec 10 000 bouteilles supplémentaires.

## Problème constaté

Les lectures groupées chargent tout le stock. La liste publique transporte déjà le détail et les étapes des recettes.

## Ce qu'il faut faire

Préparer des jeux synthétiques stables, comparer le volume lu et transmis, le nombre de requêtes et les temps. Documenter le coût avant de choisir une projection légère ou un chargement de stock ciblé.

## Critères d'acceptation

- [ ] La réponse métier est identique à stock utile constant.
- [ ] Le rapport distingue nombre de recettes, volume du stock étranger et poids des images. Chaque mesure indique sa méthode.

## Tests à ajouter ou adapter

Essayer 10, 60 et 120 recettes puis 0, 2 000 et 10 000 bouteilles hors carte. Répéter après chauffe et retour au jeu initial. Vérifier le nettoyage après arrêt.

## Points d'attention

Pas de seuil temporel bloquant sur une machine partagée. Aucune modification du cache ou du contrat public dans ce ticket.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
