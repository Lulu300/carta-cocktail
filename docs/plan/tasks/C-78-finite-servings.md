---
id: C-78
title: "Séparer les très grands nombres de portions du stock non mesuré"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [C-75]
touches: [backend/src/services/availabilityService.ts, backend/src/validation/availability.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/utils/servings.ts, frontend/src/components/ui/ServingsBadge.tsx, frontend/src/components/admin/cocktails/, frontend/src/pages/public/PublicCocktailItem.tsx]
sources: ["13-produit.md §Trois autres cas"]
branch:
pr:
---

## Contexte

Le serveur renvoie 999 quand aucun volume ne limite les portions. Une mesure réelle peut aussi atteindre ou dépasser ce nombre.

## Problème constaté

Un seul trait de 0,6 ml par verre avec 700 ml disponibles donne 1 166 doses. L’interface indique un stock illimité.

## Ce qu'il faut faire

Transmettre une indication explicite de stock non borné par une mesure, conserver le contrat de lecture des clients existants et l’utiliser dans les badges concernés.

## Critères d'acceptation

- [ ] Les nombres réels 998, 999 et 1 166 restent des nombres.
- [ ] Le cas non mesuré conserve son libellé et le cas indisponible reste à zéro.

## Tests à ajouter ou adapter

Tester une bouteille à petit dosage et un ingrédient non mesuré par les routes et par les composants. Vérifier le contrat généré et un ancien résultat en cache.

## Points d'attention

Une comparaison d’égalité à 999 seule ne suffit pas. Ne transmettre aucune donnée de stock supplémentaire aux invités.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
