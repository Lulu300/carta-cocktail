---
id: E-84
title: "Nommer de façon unique les sections des cartes de pénurie"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-74]
touches: [frontend/src/components/admin/shortages/, frontend/src/pages/admin/ShortagesPage.test.tsx, frontend/src/i18n/locales/admin/]
sources: ["13-produit.md §Le résumé de pénurie"]
branch:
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
