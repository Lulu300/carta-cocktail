---
id: E-96
title: "Montrer en entier les noms et le badge dans les cartes du menu public"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-108]
touches: [frontend/src/pages/public/PublicCocktailItem.tsx, frontend/src/pages/public/PublicCocktailItem.test.tsx, frontend/src/pages/public/BottleGroupRow.tsx, frontend/src/pages/public/MenuPublicPage.test.tsx, e2e/tests/public-layout.spec.ts]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Constat fait pendant [E-91](E-91-recipe-text-200-percent.md), au témoin de la fiche recette. Les cartes du menu masquent ce qui dépasse (`overflow-hidden`) : la page garde sa largeur, mais une partie du texte disparaît. E-91 ne modifie pas ces composants.

## Problème constaté

Trois observations séparées, mesurées sur `ee8df55c`. « Coupé » donne les pixels cachés à droite.

### A. Noms de cocktails (`PublicCocktailItem.tsx`)

En liste, à 375 px et texte à 200 %, il reste 69 px pour le nom à côté de la vignette. Des noms ordinaires sont coupés, avec ou sans photo, en anglais et en français :

| Nom | Coupé |
|---|---:|
| Negroni | 46 px |
| Pamplemousse Fizz | 151 px |
| Le Grand Voyageur du Bout du Monde | 63 px |
| Spritz (cocktail indisponible) | 11 px |

En grille, ces noms sont entiers, à 100 comme à 200 %.

Un mot de 63 lettres est coupé partout, dès la taille normale. À 375 px : 336 px en liste et 242 px en grille. À 1280 px : 174 px en liste et 389 px en grille.

### B. Badge « Indisponible pour le moment » (`PublicCocktailItem.tsx`)

En liste, à 375 px et 200 %, le badge à côté du nom est coupé, en anglais (« Currently unavailable ») et en français. En grille, il est sur la photo et reste entier. Le témoin n’a pas relevé combien de pixels manquent.

### C. Noms de bouteilles (`BottleGroupRow.tsx`)

Un nom de 63 lettres sans espace est coupé par la carte de sa catégorie, à 375 px (100 et 200 %) et à 320 px (100 %), en anglais et en français. À 1280 px, il est entier. Les noms ordinaires essayés (« Campari », « Diplomático ») sont entiers partout.

## Ce qu'il faut faire

- Donner assez de place au nom et au badge d’une ligne quand le texte est agrandi, par exemple en les laissant passer sous la vignette.
- Laisser un mot trop long se couper, dans les cartes de cocktails et les lignes de bouteilles.
- Ne pas masquer ni abréger : les points de suspension de la liste des ingrédients et de la description sont voulus et restent.

## Critères d'acceptation

- [ ] À 375 px et texte à 200 %, les noms ordinaires de cocktails sont entiers en liste, dans les deux langues.
- [ ] Dans les mêmes conditions, le badge d’indisponibilité est entier.
- [ ] Un nom de cocktail ou de bouteille sans espace est entier à 320 et 375 px, à taille normale et à 200 %.
- [ ] La présentation à taille normale ne change pas pour les noms ordinaires.

## Tests à ajouter ou adapter

- Étendre `public-layout.spec.ts` avec `expectWholeName` sur le nom du cocktail dans la liste à 200 %. Mesurer le coût en requêtes avant d’ajouter une page.
- Vérifier séparément les trois observations, avant et après.

## Points d'attention

- Le premier chargement public n’a plus que 14 octets de marge (139 986 octets sur 140 000, mesurés sur l’arbre frontend `2d6124f1`). Remesurer avant tout ajout de JavaScript aux pages publiques.
- Le badge de stock vu par l’administrateur (`ServingsBadge`) partage cette place. Il n’a pas été mesuré.
- Mesures faites dans Chromium seul, avec une API simulée et le texte agrandi par la racine.

## Journal

- 2026-12-23 — Créée pendant E-91, identifiant réservé par le coordinateur.
- 2026-12-25 — La marge de 14 octets est une mesure historique. Attendre E-108 avant tout ajout au JavaScript public et remesurer le premier chargement sous le plafond de 140 000 octets.
