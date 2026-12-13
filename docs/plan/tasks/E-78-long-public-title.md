---
id: E-78
title: "Garder un titre de carte sans espaces dans la largeur du téléphone"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-73]
touches: [frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/public/publicLayout.ts, e2e/tests/public-layout.spec.ts]
sources: ["12-mesures.md §Observations dans Chromium"]
branch:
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
