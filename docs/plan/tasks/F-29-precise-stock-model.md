---
id: F-29
title: "Migrer les stocks vers la précision validée pour le service"
phase: F
lane: backend
criticite: basse
effort: M
status: blocked
owner: mixed
depends_on: [F-28]
touches: [backend/prisma/schema.prisma, backend/prisma/migrations/, backend/src/validation/bottles.ts, backend/src/routes/bottles.ts, backend/src/utils/bottlesImport.ts, backend/src/utils/bottlesExport.ts, backend/src/services/availabilityService.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/components/admin/bottles/]
sources: ["13-produit.md §7 · Enregistrer"]
branch:
pr:
---

## Contexte

Le choix de représentation et les règles de conversion relèvent de l’étude F-28.

## Problème constaté

Au pourcentage entier près, de petites consommations peuvent ne jamais réduire le stock ou l’épuiser trop tôt.

## Ce qu'il faut faire

Appliquer la décision validée à la persistance et aux calculs de disponibilité. Prévoir lecture des formats historiques et cohérence des corrections manuelles. Isoler la migration du futur geste de service.

## Critères d'acceptation

- [ ] Les volumes historiques restent conformes à la règle de conversion approuvée.
- [ ] Des modifications fractionnaires successives restent exactes à la précision retenue. L’affichage et les exports restent cohérents après restauration.

## Tests à ajouter ou adapter

Tester les quantités limites, les allers-retours d’import, une ancienne sauvegarde et le passage au nouveau schéma sur une copie. Documenter les contrôles du banc avant la version finale.

## Points d'attention

Attendre la validation explicite du modèle et du périmètre de migration. Si le besoin est abandonné, classer aussi cette fiche et F-30 sans autoriser leur démarrage.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
