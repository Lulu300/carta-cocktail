---
id: E-105
title: "Rendre lisibles les notes de l’administrateur sur la fiche imprimée avec ses fonds"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-91]
touches: [frontend/src/index.css, frontend/src/pages/public/CocktailPublicPage.test.tsx]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [E-91](E-91-recipe-text-200-percent.md), qui ne le corrige pas. Le défaut existe aussi sans E-91. Seul l’administrateur connecté voit ces notes ; un invité ne les imprime jamais.

## Problème constaté

Quand la fiche recette est imprimée avec les fonds, les notes sont en noir sur leur encadré sombre : on ne peut pas les lire. Sans les fonds, réglage habituel d’un navigateur, elles se lisent.

### Mesuré

Chromium 159 sur Mac, vrais builds, une recette d’administrateur construite pour l’essai : 12 étapes, notes, section et bouteilles préférées.

- **Avec les fonds** : 21 PDF par build, en français et en anglais, à 100 et 200 %, avec et sans photo, sur la carte de 15 × 10 cm, A4 et A3. Dans les 21, de 31 à 37 mots sont noirs sur l’encadré sombre.
- **Sans les fonds** : tous les mots des notes se voient.
- **Avant et après E-91** : même défaut sur `953adf7d` (base), `448ec5d8` et `1646cfcb`. Les comptes diffèrent sur 4 PDF (35 ou 36 mots contre 37), parce qu’un mot est compté une fois par page et que le saut de page tombe ailleurs.

### Pas mesuré

Firefox, Safari, une vraie imprimante, les autres feuilles et les autres encadrés de l’application.

## Cause lue dans le code

À l’impression, `index.css` met tous les textes de `#recipe-card` en noir et le fond de la fiche en blanc. L’encadré des notes (`bg-surface`, `CocktailPublicPage.tsx`) garde son propre fond, celui du thème sombre.

## Ce qu’il faut faire

Donner à l’encadré des notes un fond clair à l’impression, en gardant son cadre. La règle reste dans le bloc d’impression et ne touche pas l’écran.

## Critères d’acceptation

- [ ] Fiche imprimée avec les fonds : chaque mot des notes se lit, à 100 et 200 %, avec et sans photo.
- [ ] Fiche imprimée sans les fonds : rien ne change.
- [ ] Les mots restent aux mêmes places et le nombre de pages ne change pas.
- [ ] L’écran ne change pas.

## Tests à ajouter ou adapter

`CocktailPublicPage.test.tsx` lit déjà les règles d’impression de `index.css` : y contrôler que l’encadré des notes a un fond clair. Regarder un PDF imprimé avec les fonds, avant et après.

## Points d’attention

- Vérifier qu’aucun autre bloc de la fiche ne garde un fond sombre sous un texte noir.
- E-91 modifie le même bloc d’impression : partir de sa version fusionnée.

## Journal

- 2026-12-23 — Constat pendant les essais d’impression d’E-91. Fiche demandée par le coordinateur. Rien n’est corrigé.
