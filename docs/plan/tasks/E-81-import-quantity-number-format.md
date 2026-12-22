---
id: E-81
title: "Écrire en français la quantité négative signalée à l’import"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-72]
touches: [frontend/src/components/import/ImportQuantityCorrections.tsx, frontend/src/i18n/locales/admin/]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-73](C-73-orphan-recipe-roundtrip.md) sur les textes ajoutés par [C-72](C-72-import-quantity.md).

## Problème constaté

En français, l’assistant d’import affiche « Le fichier indique 1.5. » au lieu de « 1,5 ». i18next transmet toutes les variables du message à `Intl.NumberFormat`. La variable `unit` y vaut `cl`, une unité que `Intl` refuse, et le nombre reste brut.

## Ce qu'il faut faire

Renommer la variable `unit` dans les messages concernés, comme dans `MissingSourcesList.tsx`.

## Critères d'acceptation

- [ ] Une quantité décimale négative s’affiche avec une virgule en français et un point en anglais.

## Tests à ajouter ou adapter

Tester le message en français avec une quantité décimale et une unité.

## Points d'attention

Chercher d’autres messages qui mêlent une variable `unit` et le format `number`.

## Journal

- 2026-12-22 — Créée pendant C-73.
