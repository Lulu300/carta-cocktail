---
id: E-77
title: "Partager les unités entre les lignes convertibles d’une fiche"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-73, E-76]
touches: [frontend/src/components/ui/UnitConverter.tsx, frontend/src/utils/unitConverter.ts, frontend/src/queries/public.ts, frontend/src/queries/keys.ts, frontend/src/services/api.ts, e2e/tests/units.public.spec.ts]
sources: ["12-mesures.md §Observations dans Chromium"]
branch:
pr:
---

## Contexte

Les unités de conversion sont communes aux ingrédients d’une recette.

## Problème constaté

Une fiche de six lignes convertibles a envoyé six appels aux unités, puis six autres à la visite suivante.

## Ce qu'il faut faire

Réutiliser le client de requêtes pour mutualiser le chargement à la demande. Calculer la quantité affichée depuis la mesure courante et l’unité sélectionnée.

## Critères d'acceptation

- [ ] Une requête applicative à froid suffit pour six lignes et une fiche non convertible n’en demande aucune.
- [ ] Une erreur laisse lisibles les quantités originales. Une nouvelle quantité recalcule la sélection.

## Tests à ajouter ou adapter

Compter les appels avec MSW puis dans le navigateur une fois le service worker installé. Tester la fraîcheur, le changement de quantité et les choix indépendants par ligne.

## Points d'attention

Distinguer les requêtes applicatives du réchauffement initial du cache hors ligne. Vérifier la marge du budget public.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
