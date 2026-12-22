---
id: C-85
title: "Décrire les pénuries par le seuil d'alerte dans OpenAPI et MCP"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-74]
touches: [backend/src/routes/shortages.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json]
sources: ["13-produit.md §Le résumé de pénurie"]
branch:
pr:
---

## Contexte

`GET /api/shortages` et l'outil MCP `list_shortages` listent les catégories sous leur seuil d'alerte, `(desiredStock − 1) × 100 + minimumPercent`.

## Problème constaté

Leurs descriptions annoncent les catégories sous leur stock souhaité (`desired stock`). Une catégorie entre le seuil et la cible n'est pourtant pas listée, et `requiredPercent` est le seuil, pas la cible. Constat préexistant, relevé pendant la relecture de E-74.

## Ce qu'il faut faire

Nommer le seuil d'alerte dans le résumé OpenAPI et la description MCP, expliquer que `requiredPercent` le porte, et régénérer les contrats concernés.

## Critères d'acceptation

- [ ] Les descriptions OpenAPI et MCP distinguent le seuil d'alerte du stock souhaité.
- [ ] La réponse et la règle de déclenchement restent identiques.

## Tests à ajouter ou adapter

Mettre à jour l'instantané des outils MCP. Les tests des pénuries passent sans changement d'assertion.

## Points d'attention

Un client MCP qui construit une liste de courses a besoin de `category.desiredStock` pour la quantité à racheter.

## Journal

- 2026-12-22 — Créée depuis la relecture indépendante de la PR #376 (E-74).
