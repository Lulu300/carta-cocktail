---
id: C-101
title: "Vérifier l’unicité des catégories et unités dans la transaction"
phase: C
lane: backend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: []
touches: [backend/src/routes/categories.ts, backend/src/routes/units.ts, backend/src/services/categoryTypeService.ts, backend/src/routes/categories.test.ts, backend/src/routes/units.test.ts, backend/src/test/gate.ts]
sources: ["14-audit.md §BE-05", "14-audit.md §BE-10", "14-audit.md §BE-12"]
branch:
pr:
---

## Contexte

C-07 impose une comparaison insensible à la casse. Les écritures peuvent venir de plusieurs onglets ou clients.

## Problème constaté

Le contrôle puis l’écriture sont séparés. Une course pourrait créer deux variantes ou laisser un type isolé. L’audit ne l’a pas reproduite.

## Ce qu'il faut faire

Reproduire avec deux appels synchronisés. Faire passer vérification, résolution du type et écriture par la même transaction, y compris en modification. Conserver les clés normalisées et les refus existants.

## Critères d'acceptation

- [ ] Deux créations concurrentes incompatibles donnent un succès et un conflit, avec une seule ligne persistée.
- [ ] Un échec après création du type annule aussi celle-ci. Une modification légitime de sa propre casse reste possible.

## Tests à ajouter ou adapter

Tester création contre création puis contre renommage, catégories et abréviations, accents composés et décomposés. Réutiliser la barrière des tests de sauvegarde. Sur la version Prisma verrouillée, relever à part le résultat d’une attente prolongée du verrou.

## Points d'attention

Ne pas modifier le traitement des fichiers de C-93. Une expiration rendue en 500 reste à confirmer avant d’envisager une modification du gestionnaire global.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-05, BE-10, BE-12).
