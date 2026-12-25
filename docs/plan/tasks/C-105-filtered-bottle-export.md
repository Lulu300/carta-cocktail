---
id: C-105
title: "Exporter exactement les bouteilles filtrées et afficher leur nombre"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-108]
touches: [backend/src/routes/bottles.ts, backend/src/validation/bottles.ts, backend/src/utils/bottlesExport.ts, backend/src/contracts/frontendTypes.ts, backend/src/i18n/, frontend/src/types/generated.ts, frontend/src/services/api.ts, frontend/src/components/admin/bottles/useBottleFilters.ts, frontend/src/components/admin/bottles/ExportMenu.tsx, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/i18n/locales/admin/, frontend/src/pages/admin/BottlesPage.test.tsx, backend/src/routes/bottles.test.ts]
sources: ["14-audit.md §V7", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Le bouton d’export propose JSON et CSV sur le stock filtré. L’écran accepte une catégorie saisie librement dans la langue affichée.

## Problème constaté

Le filtre envoyé ne contient que l’identifiant d’une catégorie choisie. Taper un nom sans sélectionner la catégorie peut donc élargir le fichier à tout le stock.

## Ce qu'il faut faire

Faire dériver la sélection et le nombre annoncé de la liste filtrée à l’écran, avant pagination, avec l’ordre affiché. Compter les bouteilles individuelles des groupes et de l’historique filtré. Transporter la sélection sans perte, avec validation serveur, et conserver les formats d’échange.

## Critères d'acceptation

- [ ] Les identifiants, l’ordre et le total annoncés correspondent au contenu des deux exports, quelle que soit la combinaison de filtres.
- [ ] Une liste vide ne déclenche jamais un export intégral. Une sélection devenue invalide est signalée clairement en français et anglais.
- [ ] Une grande sélection ne dépasse pas les limites de transport. Les exports existants sans filtre restent compatibles.

## Tests à ajouter ou adapter

Comparer écran, compteur et fichiers décodés pour catégorie tapée ou choisie, nom traduit, emplacement, filtres combinés, groupes, historique, plusieurs pages, aucun résultat et ligne supprimée entre affichage et export.

## Points d'attention

Ne pas reconstituer indépendamment la recherche dans les deux paquets. Préserver les données de réimport et le contrôle d’accès.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V7, Accords).
