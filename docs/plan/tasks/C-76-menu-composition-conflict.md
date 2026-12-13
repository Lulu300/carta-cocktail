---
id: C-76
title: "Détecter une modification périmée de la composition d’une carte"
phase: C
lane: backend
criticite: haute
effort: L
status: blocked
owner: mixed
depends_on: [C-70, C-71]
touches: [backend/src/routes/menus.ts, backend/src/validation/menus.ts, frontend/src/components/admin/menus/, frontend/src/queries/menus.ts, frontend/src/services/api.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, backend/src/i18n/, frontend/src/i18n/locales/admin/, backend/prisma/schema.prisma, backend/prisma/migrations/, backend/src/routes/menuSections.ts, backend/src/routes/menuBottles.ts, backend/src/services/menuSyncService.ts, e2e/tests/menu-conflict.spec.ts]
sources: ["11-fiabilite.md §Q7"]
branch:
pr:
---

## Contexte

Le même administrateur peut ouvrir deux onglets ou utiliser l’éditeur en parallèle d’un script.

## Problème constaté

Après deux lectures de X, A ajoute Y et B masque X. Les deux écritures réussissent et Y disparaît de la carte.

## Ce qu'il faut faire

Protéger l’écriture de composition avec une révision vérifiée atomiquement ou une opération ciblée. En cas de conflit, conserver les modifications déjà enregistrées, présenter le dernier état et permettre de rejouer le seul geste concerné.

## Critères d'acceptation

- [ ] Le scénario X et Y conserve Y ou signale le conflit avant la seconde écriture.
- [ ] Aucune ligne masquée ne redevient visible par écrasement. Une mise à jour de section invalide aussi la lecture périmée.

## Tests à ajouter ou adapter

Deux clients API et deux onglets Playwright, avec ordre inversé. Vérifier la file de sauvegarde rapide, le tri, la suppression d’une section et le résultat public. Vérifier la migration si nécessaire.

## Points d'attention

Faire valider le comportement des anciens clients API et MCP avant de changer le contrat. Menu.updatedAt seul ne couvre pas les sections. Découper la migration et l’interface si la solution dépasse deux jours.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
