---
id: F-25
title: "Imprimer un QR code pour une carte publiée"
phase: F
lane: frontend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [F-22]
touches: [frontend/src/pages/admin/MenusPage.tsx, frontend/src/components/admin/menus/, frontend/src/i18n/locales/admin/, frontend/package.json, frontend/package-lock.json, e2e/tests/publish-menu.spec.ts]
sources: ["13-produit.md §4 · Imprimer"]
branch:
pr:
---

## Contexte

Une affiche sur la table doit fonctionner sans session administrateur.

## Problème constaté

L’adresse d’administration peut différer de l’adresse accessible aux invités et les anciens liens deviennent invalides si le slug change.

## Ce qu'il faut faire

Générer le QR code localement à la demande dans l’administration. Afficher nom et adresse absolue à confirmer avant impression. Avertir lors du changement de slug d’une carte publiée.

## Critères d'acceptation

- [ ] Le code décodé ouvre la bonne carte chez un invité, sans jeton ni donnée de session.
- [ ] Aucune carte privée ne propose l’impression pour diffusion. L’URL reste lisible sur papier.
- [ ] Le générateur ne fait pas partie du chargement initial public.

## Tests à ajouter ou adapter

Tester une adresse locale distincte de l’adresse publique, un changement de slug et une dépublication. Décoder réellement le résultat et l’ouvrir dans un contexte vierge.

## Points d'attention

Examiner la dépendance éventuelle, sa licence et son coût. Aucun service de QR code externe.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
