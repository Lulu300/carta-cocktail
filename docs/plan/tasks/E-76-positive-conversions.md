---
id: E-76
title: "Éviter les doses nulles lors de la conversion"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: [D-54]
touches: [frontend/src/components/ui/UnitConverter.tsx, frontend/src/utils/unitConverter.ts, frontend/src/i18n/locales/public/]
sources: ["13-produit.md §Une dose positive"]
branch:
pr:
---

## Contexte

Le convertisseur propose toutes les unités de volume connues.

## Problème constaté

Un trait de 0,6 ml ou 1 ml converti en tasse de 250 ml est affiché comme 0 tasse.

## Ce qu'il faut faire

Garder la précision pendant le calcul. Écarter une conversion inutilisable ou adapter sa présentation avant affichage et impression.

## Critères d'acceptation

- [ ] Une dose strictement positive ne devient jamais une dose nulle dans la liste ou la recette imprimée.
- [ ] La quantité initiale est restituée sans dérive au retour à l’unité d’origine.

## Tests à ajouter ou adapter

Tester le trait, 1 ml, les fractions usuelles, une unité non convertible et le changement de langue. Vérifier sélection, réinitialisation et impression.

## Points d'attention

Conserver les conventions de pluriel et de fractions. Ne pas changer les quantités stockées.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
