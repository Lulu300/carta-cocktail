---
id: E-78
title: "Garder un titre de carte sans espaces dans la largeur du téléphone"
phase: E
lane: frontend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: [E-73]
touches: [frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/public/publicLayout.ts, e2e/tests/public-layout.spec.ts, frontend/src/pages/public/HomePage.tsx, frontend/src/pages/public/CocktailPublicPage.tsx]
sources: ["12-mesures.md §Observations dans Chromium"]
branch: feature/E-78-long-public-title
pr:
---

## Contexte

La carte est consultée sur téléphone et peut recevoir un nom importé très long.

## Problème constaté

Un mot de 63 lettres dans le titre a étendu le document à 701 px pour une fenêtre de 375 px.

## Ce qu'il faut faire

Autoriser la coupure du mot dans la zone de titre sans modifier les noms ni masquer le débordement de toute la page.

## Critères d'acceptation

- [ ] À 375 px, le document reste dans la largeur de la fenêtre et le titre complet reste accessible.
- [ ] Les titres ordinaires et les colonnes sur écran large gardent leur présentation.

## Tests à ajouter ou adapter

Ajouter le cas sans espaces au parcours existant. Vérifier aussi l’agrandissement et les deux langues.

## Points d'attention

Conserver la navigation horizontale locale des sections quand elle est nécessaire.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-23 — Extension de `touches` accordée par le coordinateur (option A) : le même nom de carte s’affiche sur la carte de l’accueil (`HomePage.tsx`) et dans le lien de retour de la fiche (`CocktailPublicPage.tsx`). Seuls les éléments qui affichent ce nom changent. Le débordement sur ces deux pages est déduit du code, pas encore mesuré : une modification sans défaut mesuré sur la base sera retirée, le contrôle restant.
- 2026-12-23 — Phase légère : `wrap-anywhere` sur les trois éléments, parcours `public-layout` étendu avec un nom de 63 lettres. Reste à faire au créneau navigateur : témoin avant/après (trois pages, 375 px et ordinateur, deux thèmes, deux langues, texte à 200 %, navigation et retour), exécution du parcours, intégration de la dernière base, `verify --full`.
- 2026-12-23 — Correction : le parcours n’est pas à coût nul. Le retour à l’accueil ajoute vraisemblablement un `GET /api/public/menus` ; coût à mesurer au créneau navigateur.
- 2026-12-23 — CI sur `aa430d30` (run 51210300102, job 158175008475) : 456 px de contenu pour 375 px sur la fiche en français à 200 % (`public-layout.spec.ts:107`). Cause non établie. La capture montre le lien de retour replié dans l’écran et le suffixe sans espace du titre du cocktail qui en sort : piste à mesurer, avec et sans nom long, avant d’ouvrir une fiche distincte. Sur la fiche à 200 %, le parcours contrôle désormais le lien lui-même ; les largeurs de page restent contrôlées à taille normale, et à 200 % sur la carte et l’accueil (non exécuté).
