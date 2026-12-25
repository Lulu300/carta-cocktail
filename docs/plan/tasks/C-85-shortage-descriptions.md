---
id: C-85
title: "Décrire les pénuries par le seuil d'alerte dans OpenAPI et MCP"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-74]
touches: [backend/src/routes/shortages.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, docs/operations.md, backend/src/validation/bottles.ts]
sources: ["13-produit.md §Le résumé de pénurie"]
branch: docs/C-85-shortage-descriptions
pr: 407
---

## Contexte

`GET /api/shortages` et l'outil MCP `list_shortages` listent les catégories sous leur seuil d'alerte, `(desiredStock − 1) × 100 + minimumPercent`.

## Problème constaté

Leurs descriptions annoncent les catégories sous leur stock souhaité (`desired stock`). Une catégorie entre le seuil et la cible n'est pourtant pas listée, et `requiredPercent` est le seuil, pas la cible. Constat préexistant, relevé pendant la relecture de E-74.

## Ce qu'il faut faire

Nommer le seuil d'alerte dans le résumé OpenAPI et la description MCP, expliquer que `requiredPercent` le porte, et régénérer les contrats concernés.

## Critères d'acceptation

- [x] Les descriptions OpenAPI et MCP distinguent le seuil d'alerte du stock souhaité.
- [x] La réponse et la règle de déclenchement restent identiques.

## Tests à ajouter ou adapter

Mettre à jour l'instantané des outils MCP. Les tests des pénuries passent sans changement d'assertion.

## Points d'attention

Un client MCP qui construit une liste de courses a besoin de `category.desiredStock` pour la quantité à racheter.

## Journal

- 2026-12-22 — Créée depuis la relecture indépendante de la PR #376 (E-74).
- 2026-12-23 — Première phase. Le résumé et la description OpenAPI ainsi que la description MCP nomment le seuil d'alerte et précisent que seules les catégories sous ce seuil sont listées, que `requiredPercent` le porte en pourcentage de bouteille et que `category.desiredStock` est la cible en bouteilles. Instantané MCP mis à jour par son seul test ; `frontend/src/types/generated.ts` est inchangé après régénération ; schémas, calcul, réponses et assertions des tests inchangés. Tests ciblés (143), types, lint et format passent. Constat non corrigé, hors critères : le commentaire du schéma `Shortage` dans `backend/src/validation/bottles.ts` dit encore « desired stock » ; il n'est publié ni dans OpenAPI ni dans MCP. Restent l'intégration de la dernière base, la validation complète et la relecture indépendante.
- 2026-12-23 — Suites de la relecture intermédiaire de `086c343f`. Périmètre étendu à `docs/operations.md`, dont le tableau MCP présentait encore le stock souhaité comme seuil de `list_shortages`, et à `backend/src/validation/bottles.ts`, pour le seul commentaire du schéma `Shortage` qui portait la même erreur (schéma inchangé). Ce commentaire était le constat non corrigé de la première phase. La description MCP perd sa redondance et met les noms de champs entre accents graves, comme le reste du catalogue.
- 2026-12-23 — `develop` à `692e9c20` intégré par le commit de fusion `15a11cd4`, sans conflit ni recoupement avec E-89. La [PR #407](https://github.com/Lulu300/carta-cocktail/pull/407) change seulement des descriptions et un commentaire : schémas, calcul, réponses et assertions sont inchangés, `frontend/src/types/generated.ts` aussi après régénération. La vérification ciblée passe sur `15a11cd4` (2 508 tests backend sans test ignoré, Smoke, 30 parcours Chromium et 14 mobiles, pics de 496 et 225 requêtes sur 600, aucun 429). Le job E2E `158398791736` de l'ancienne tête a dépassé 15 min à l'installation des paquets apt, avant tout test : essai sans résultat. La vérification complète, la CI et la relecture de la tête finale sont consignées dans la PR.
