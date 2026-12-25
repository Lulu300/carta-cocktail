---
id: E-76
title: "Éviter les doses nulles lors de la conversion"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [D-54]
touches: [frontend/src/components/ui/UnitConverter.tsx, frontend/src/utils/unitConverter.ts, frontend/src/i18n/locales/public/, e2e/support/api.ts, e2e/tests/public-layout.spec.ts]
sources: ["13-produit.md §Une dose positive"]
branch: fix/E-76-positive-conversions
pr: 358
---

## Contexte

Le convertisseur propose toutes les unités de volume connues.

## Problème constaté

Un trait de 0,6 ml ou 1 ml converti en tasse de 250 ml est affiché comme 0 tasse.

## Ce qu'il faut faire

Garder la précision pendant le calcul. Écarter une conversion inutilisable ou adapter sa présentation avant affichage et impression.

## Critères d'acceptation

- [x] Une dose strictement positive ne devient jamais une dose nulle dans la liste ou la recette imprimée.
- [x] La quantité initiale est restituée sans dérive au retour à l’unité d’origine.

## Tests à ajouter ou adapter

Tester le trait, 1 ml, les fractions usuelles, une unité non convertible et le changement de langue. Vérifier sélection, réinitialisation et impression.

## Points d'attention

Conserver les conventions de pluriel et de fractions. Ne pas changer les quantités stockées.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-13 — [PR #358](https://github.com/Lulu300/carta-cocktail/pull/358). L’arrondi intervient à l’affichage. Un trait donne « 0,0024 tasse » et 1 ml donne « 0,004 tasse ». Sous 0,01, le format local conserve jusqu’à trois chiffres significatifs. Sous 0,000001, la notation scientifique évite de masquer le premier chiffre non nul. Seule l’unité choisie est mémorisée. Le retour à la dose d’origine reprend la valeur de la recette, sans modifier les données.
- 2026-12-13 — Extension à `e2e/support/api.ts` pour choisir le trait parmi les unités déjà chargées et à `e2e/tests/public-layout.spec.ts` pour vérifier l’impression dans le parcours existant à 375 px. Même avec la liste ouverte, seule la dose choisie apparaît sur la fiche imprimée. Les 1 977 tests du frontend et les 34 parcours Playwright passent lors de la vérification ciblée.
