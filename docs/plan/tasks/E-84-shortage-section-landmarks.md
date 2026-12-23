---
id: E-84
title: "Nommer de façon unique les sections des cartes de pénurie"
phase: E
lane: frontend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: [E-74]
touches: [frontend/src/components/admin/shortages/, frontend/src/pages/admin/ShortagesPage.test.tsx, frontend/src/i18n/locales/admin/]
sources: ["13-produit.md §Le résumé de pénurie"]
branch: feature/E-84-shortage-section-landmarks
pr:
---

## Contexte

Chaque carte de pénurie a une section « Bouteilles de cette catégorie (n) » et une section « Cocktails qui l'utilisent (n) », chacune exposée comme une région nommée par son titre.

## Problème constaté

Deux cartes avec le même total donnent le même nom à leurs régions : axe signale `landmark-unique`, et un lecteur d'écran ne peut pas les distinguer dans la liste des régions. Le constat précède E-74 : ces sections et leurs noms ne sont pas modifiés par cette tâche. Il a été relevé sur la version après E-74, au contrôle de rendu à 375 et 1024 px en français et en anglais, avec trois éléments signalés par passage.

Limites du constat : API simulée dans Chromium, sans pile ni lecteur d'écran réel, et avec des totaux volontairement identiques entre cartes. La version avant E-74 n'a pas été mesurée au navigateur.

## Ce qu'il faut faire

Donner à chaque région un nom qui identifie sa catégorie, ou retirer le rôle de région, sans alourdir les titres visibles.

## Critères d'acceptation

- [ ] Avec au moins deux cartes aux mêmes totaux de bouteilles et de cocktails, axe ne signale plus `landmark-unique`, en français et en anglais.
- [ ] Les titres visibles et les liens des cartes restent compréhensibles et inchangés au clavier.

## Tests à ajouter ou adapter

Passer axe dans `ShortagesPage.test.tsx` avec plusieurs cartes de même total, en français et en anglais, et le confirmer dans un navigateur.

## Points d'attention

Deux catégories peuvent avoir des noms traduits proches : vérifier l'unicité sur le nom affiché.

## Journal

- 2026-12-22 — Créée depuis le contrôle de rendu de E-74 (PR #376). Identifiant réservé par le coordinateur.
- 2026-12-23 — Retrait du rôle de région des blocs « Bouteilles » et « Cocktails » (autre possibilité de la fiche). `Category.name` est unique mais pas ses traductions : ajouter le nom affiché au nom des régions laisserait deux régions homonymes. La carte reste un `article` nommé par sa catégorie et les titres h3 restent atteignables. Aucun texte, lien ni fichier d'i18n modifié.
- 2026-12-23 — Phase légère sous Node 26.15.0, base `1d8f4458`. Avant correctif, les quatre cas axe (FR et EN, liste de courses fermée et ouverte) échouent sur `landmark-unique`. Après, les 32 tests de `ShortagesPage.test.tsx` passent, ainsi que `tsc -b` et ESLint sur les fichiers touchés. La violation est d'impact « moderate » : le test lit `violations` directement, car `toHaveNoViolations` ne retient que « serious » et « critical ».
- 2026-12-23 — Reste à faire : intégrer la dernière base, contrôle navigateur (plusieurs cartes, 375 et 1024 px, deux thèmes, FR et EN, navigation au clavier, liste de courses ouverte et fermée), impression de la liste (F-24), `verify.mjs E-84 --full --json`, puis cocher les critères. jsdom ne vérifie ni le rendu, ni l'impression, ni la restitution par un lecteur d'écran, et le test clavier part du premier lien de la carte.
