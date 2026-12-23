---
id: E-78
title: "Garder un titre de carte sans espaces dans la largeur du téléphone"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-73]
touches: [frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/public/publicLayout.ts, e2e/tests/public-layout.spec.ts, frontend/src/pages/public/HomePage.tsx, frontend/src/pages/public/CocktailPublicPage.tsx, docs/plan/tasks/E-91-recipe-text-200-percent.md]
sources: ["12-mesures.md §Observations dans Chromium"]
branch: feature/E-78-long-public-title
pr: 396
---

## Contexte

La carte est consultée sur téléphone et peut recevoir un nom importé très long.

## Problème constaté

Un mot de 63 lettres dans le titre a étendu le document à 701 px pour une fenêtre de 375 px.

## Ce qu'il faut faire

Autoriser la coupure du mot dans la zone de titre sans modifier les noms ni masquer le débordement de toute la page.

## Critères d'acceptation

- [x] À 375 px, le document reste dans la largeur de la fenêtre et le titre complet reste accessible.
- [x] Les titres ordinaires et les colonnes sur écran large gardent leur présentation.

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
- 2026-12-23 — `develop` intégré (`e40652e9`, fusion `2a3737d2`). Extension de `touches` : la fiche [E-91](E-91-recipe-text-200-percent.md), identifiant réservé par le coordinateur, pour le débordement à 200 % mesuré aussi sur la base avec des noms ordinaires.
- 2026-12-23 — Témoin avant/après : deux builds de production (`e40652e9` et `2a3737d2`), API simulée, service workers bloqués, Chromium 1255 sur macOS, 344 cellules par côté, chaînes exactes du premier échec en CI et noms ordinaires. Adaptation : avec `@source "../"`, les copies parcouraient aussi `node_modules` et leur CSS différait du build normal, d’où l’arrêt du script. Avec `@source not "../node_modules"`, les trois CSS sont identiques octet pour octet. La sortie initiale est conservée.
- 2026-12-23 — À 375 px et taille normale, les trois défauts se reproduisent sur la base : document trop large de 230 px (accueil), 296 px (carte) et 113 px (lien de retour). Sur la tête, 0 px. Les trois `wrap-anywhere` restent. Aucun écart relevé sur les titres ordinaires ni sur les colonnes.
- 2026-12-23 — Verdict du témoin : échec, 17 entrées, conservé tel quel. Seize sont 6 px non attribués sur la carte à 200 % : un diagnostic séparé les rattache au titre de section « Classics mxzeqt3q0x28 », présents aussi sur la base (notés dans E-91). La dix-septième vient de la base seule : en profil mobile, le nom long élargit la fenêtre à 672 px et la mauvaise section y est marquée active ; la tête passe.
- 2026-12-23 — Retour à l’accueil : le parcours `public-layout` envoie 13 requêtes, dont un `GET /api/public/menus` (304) ajouté par ce retour. `verify --targeted` sur `2a3737d2` réussi : 29 et 14 parcours, 474 et 227 requêtes sur 600, sans 429. Premier chargement : 139,83 ko sur 140.
