---
id: F-30
title: "Confirmer et annuler une consommation réelle de stock"
phase: F
lane: frontend
criticite: basse
effort: L
status: blocked
owner: mixed
depends_on: [F-29]
touches: [backend/prisma/schema.prisma, backend/prisma/migrations/, backend/src/services/, backend/src/routes/, backend/src/validation/, backend/src/i18n/, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/services/api.ts, frontend/src/queries/, frontend/src/components/admin/cocktails/, frontend/src/pages/admin/CocktailFormPage.tsx, frontend/src/i18n/locales/admin/, e2e/tests/servings.spec.ts]
sources: ["13-produit.md §7 · Enregistrer"]
branch:
pr:
---

## Contexte

La simulation et une représentation des stocks assez précise précèdent toute écriture.

## Problème constaté

L’administrateur doit pouvoir indiquer les bouteilles vraiment utilisées sans risquer un double débit.

## Ce qu'il faut faire

Après validation du périmètre, présenter les volumes avant et après, les alternatives et les lignes manuelles. Valider le choix réel dans une transaction idempotente et tracer son annulation.

## Critères d'acceptation

- [ ] Un double clic ne produit qu’un débit. Une quantité modifiée depuis l’aperçu déclenche une nouvelle confirmation.
- [ ] L’annulation conserve les autres mouvements. Une opération refusée ne modifie aucun niveau.

## Tests à ajouter ou adapter

Tester la concurrence, le manque de stock, les petites doses, les droits en lecture seule et une annulation après un autre débit. Couvrir un service complet dans le navigateur.

## Points d'attention

Décider des droits d’écriture et de la durée de conservation avant mise en œuvre. Découper le service et son interface en PR liées après cette décision si nécessaire.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
