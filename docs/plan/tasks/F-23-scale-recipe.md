---
id: F-23
title: "Multiplier et imprimer les quantités pour une tournée"
phase: F
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-77, C-70, C-71]
touches: [frontend/src/pages/public/CocktailPublicPage.tsx, frontend/src/components/ui/UnitConverter.tsx, frontend/src/utils/unitConverter.ts, frontend/src/i18n/locales/public/, e2e/tests/units.public.spec.ts]
sources: ["13-produit.md §2 · Préparer"]
branch:
pr:
---

## Contexte

Une personne souhaite préparer plusieurs verres de la même recette sans recopier les mesures.

## Problème constaté

Le calcul mental devient délicat avec les fractions et les conversions.

## Ce qu'il faut faire

Ajouter un sélecteur positif de nombre de verres, initialement à un. Multiplier avant de convertir et d’arrondir. Imprimer le nombre de verres et les mesures choisies.

## Critères d'acceptation

- [ ] Quatre fois 2 cl donnent 8 cl ou 80 ml. Un demi-citron devient deux citrons.
- [ ] Revenir à un verre restitue les quantités initiales. Une unité déjà choisie suit le multiplicateur.
- [ ] Les étapes libres restent inchangées avec un rappel. Stock, recette et export JSON restent intacts.

## Tests à ajouter ou adapter

Tester les fractions, les entrées invalides, une conversion avant et après le changement et l’impression. Vérifier les décimales françaises et le chargement hors ligne.

## Points d'attention

Ne pas déduire le stock. Préserver le budget de la carte publique en contrôlant le chargement du composant.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
