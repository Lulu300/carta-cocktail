---
id: F-26
title: "Dupliquer une carte de cocktails en brouillon"
phase: F
lane: frontend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [F-22, C-76]
touches: [backend/src/routes/menus.ts, backend/src/validation/menus.ts, frontend/src/components/admin/menus/, frontend/src/queries/menus.ts, frontend/src/services/api.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, backend/src/i18n/, frontend/src/i18n/locales/admin/, frontend/src/pages/admin/MenusPage.tsx, e2e/tests/publish-menu.spec.ts, backend/src/services/menuComposition.ts]
sources: ["13-produit.md §5 · Repartir", "14-audit.md §BE-06"]
branch:
pr:
---

## Contexte

Une soirée reprend souvent les sections et une partie des recettes d’une carte précédente.

## Problème constaté

La reconstitution manuelle oblige à refaire le classement et risque de modifier la carte publiée.

## Ce qu'il faut faire

Créer une copie privée et atomique sous un nouveau nom et un slug disponible. Recopier les sections, leur ordre et les états masqués en référençant les mêmes recettes.

Réutiliser le service de composition de C-76 et vérifier l’indépendance des versions lors des modifications ultérieures.

## Critères d'acceptation

- [ ] Chaque section appartient à la copie. Modifier l’ordre ou retirer une recette de la copie laisse l’original intact.
- [ ] Le brouillon est inaccessible aux invités. Une adresse déjà prise ne laisse aucune copie partielle.

## Tests à ajouter ou adapter

Tester une carte avec et sans sections, les éléments masqués, un slug en conflit, l’accès invité et une modification de la copie.

## Points d'attention

Limiter cette version aux cartes de cocktails. Expliquer le partage des recettes. Aucune duplication des exclusions des cartes système.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-25 — Attendre C-76 pour réutiliser son service de composition. Ce fichier est ajouté à `touches` afin d’éviter une seconde logique de copie et de version.
