---
id: E-91
title: "Tenir la fiche recette dans le téléphone avec le texte à 200 %"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: []
touches: [frontend/src/pages/public/GlassCountField.tsx, frontend/src/pages/public/CocktailPublicPage.tsx, frontend/src/index.css, e2e/tests/public-layout.spec.ts]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [E-78](E-78-long-public-title.md) (PR #396), au témoin avant/après de la carte publique. E-78 traite le nom de carte sans espaces. Ce débordement n'en dépend pas : il se produit aussi avec des noms ordinaires, avant et après E-78.

## Problème constaté

À 375 px, avec le texte à 200 %, la fiche recette publique déborde de la fenêtre.

### Mesuré

- Sur `develop` au commit `e40652e9` et sur la branche E-78 au commit `2a3737d2`, avec les mêmes largeurs.
- Deux builds de production, API simulée, Chromium 1255 de Playwright sans interface sur macOS, 375 px.
- Noms ordinaires (« Winter menu », « Le Grand Voyageur du Bout du Monde », « Lime », « Classics », 1 verre) : 90 px en anglais, 80 px en français. Le seul élément dont le masquage réduit la largeur est le `span` de 160 px (`w-20`) du champ « Number of glasses » (`GlassCountField.tsx`), à droite du libellé qui ne se replie pas à côté (`shrink-0`).
- Chaînes du premier échec en CI (cocktail, ingrédient et section suffixés, 4 verres) : 110 px en anglais, 80 px en français. La section des ingrédients et l'article de la recette débordent aussi ; leurs éléments ne sont pas tous isolés.

### Observation voisine, sur la carte

Avec la section « Classics mxzeqt3q0x28 », le titre de section de la carte dépasse de 6 px à 200 %, sur les deux mêmes commits. Avec « Classics », il ne dépasse pas. Le masquage du titre supprime le débordement. La cause est déduite de `rules-around` (`index.css`) : deux filets qui ne rétrécissent pas autour d'un mot sans coupure.

### Limites

La CI Linux avait relevé 456 px sur la fiche en français à 200 % (`aa430d30`). La mesure macOS (80 px) en est proche, sans prouver la cause sur Linux. Seule l'émulation d'un texte racine à 200 % a été observée, pas le réglage d'un téléphone.

## Ce qu'il faut faire

- Laisser le champ du nombre de verres et son libellé passer à la ligne quand la place manque.
- Autoriser la coupure des longs mots de la recette et des titres de section, sans masquer le débordement de la page ni tronquer.

## Critères d'acceptation

- [ ] À 375 px et texte à 200 %, la fiche recette tient dans la fenêtre avec des noms ordinaires, dans les deux langues.
- [ ] Un titre de section sans espaces tient dans la fenêtre à 200 %.
- [ ] La présentation à taille normale et l'impression de la fiche ne changent pas.

## Tests à ajouter ou adapter

Étendre `public-layout.spec.ts` : après E-78, la fiche à 200 % n'y contrôle que le lien de retour. Rétablir le contrôle de la largeur de la page.

## Points d'attention

Seul Chromium a été observé.

## Journal

- 2026-12-23 — Créée pendant E-78 (PR #396), identifiant réservé par le coordinateur.
