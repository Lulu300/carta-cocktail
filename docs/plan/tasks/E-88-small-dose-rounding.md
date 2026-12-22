---
id: E-88
title: "Arrondir plus finement les petites doses converties"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-76]
touches: [frontend/src/utils/unitConverter.ts, frontend/src/utils/unitConverter.test.ts, frontend/src/components/ui/UnitConverter.test.tsx]
sources: []
branch:
pr:
---

## Contexte

Le convertisseur de la recette publique arrondit une conversion à deux décimales dans une unité de plus de 1 ml, comme la tasse. Depuis [E-76](E-76-positive-conversions.md), une valeur sous 0,01 garde trois chiffres significatifs pour ne jamais afficher zéro.

## Problème constaté

Juste au-dessus de 0,01, l’arrondi à deux décimales fausse nettement la dose. Exemples pour des traits de 0,6 ml convertis en tasses de 250 ml, calculés avec les fonctions de l’application :

| Dose | Valeur exacte | Affichage | Écart |
| --- | ---: | ---: | ---: |
| 4 traits | 0,0096 tasse | 0,0096 tasse | aucun |
| 5 traits | 0,012 tasse | 0,01 tasse | −17 % |
| 6 traits | 0,0144 tasse | 0,01 tasse | −31 % |
| 7 traits | 0,0168 tasse | 0,02 tasse | +19 % |

Cinq et six traits donnent la même mesure, et quatre traits s’affichent avec plus de précision que cinq.

## Ce qu'il faut faire

Revoir la précision de `roundQuantity` pour les petites valeurs au-dessus du seuil, sans ajouter de décimales inutiles aux doses courantes.

## Critères d'acceptation

- [ ] Les doses du tableau restent distinctes et croissantes, avec un écart inférieur à 5 %.
- [ ] Les conversions courantes en cl, ml, onces et cuillères gardent leur affichage actuel, comme les fractions de tasse.
- [ ] Une dose positive ne devient jamais nulle.

## Tests à ajouter ou adapter

Tester les quatre doses du tableau en français et en anglais, les valeurs de part et d’autre du seuil et les conversions courantes déjà couvertes.

## Points d'attention

Ne pas modifier la quantité enregistrée ni le calcul du nombre de verres de [F-23](F-23-scale-recipe.md), qui multiplie avant d’arrondir. Le chargement initial de la carte publique est proche de sa limite.

## Journal

- 2026-12-22 — Créée pendant F-23, à la suite de la relecture de la PR #391. L’arrondi à deux décimales est antérieur à F-23 et à E-76, qui l’a gardé au-dessus de 0,01. Il touche déjà une recette de cinq traits pour un verre. Choisir plusieurs verres rend le cas plus fréquent. Distincte d’E-76, qui traitait les doses affichées à zéro.
