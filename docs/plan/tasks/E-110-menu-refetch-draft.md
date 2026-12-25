---
id: E-110
title: "Conserver le brouillon de carte après un échec de relecture"
phase: E
lane: frontend
criticite: haute
effort: S
status: todo
owner: agent
depends_on: []
touches: [frontend/src/components/admin/menus/MenuEditorLayout.tsx, frontend/src/components/admin/menus/MenuInfoForm.tsx, frontend/src/components/admin/menus/useMenuMutation.ts, frontend/src/queries/menus.ts, frontend/src/pages/admin/MenuEditPage.tsx, frontend/src/pages/admin/MenuBottleEditPage.tsx, frontend/src/pages/admin/MenuEditPage.test.tsx, frontend/src/pages/admin/MenuBottleEditPage.test.tsx, frontend/src/i18n/locales/admin/, e2e/tests/publish-menu.spec.ts]
sources: ["14-audit.md §V4", "14-audit.md §S2"]
branch:
pr:
---

## Contexte

La composition est enregistrée immédiatement. Le formulaire d’informations garde séparément les changements en attente.

## Problème constaté

Après retrait d’un cocktail, un 429 ou l’épuisement des tentatives démonte le formulaire. Le nouvel essai rétablit la description enregistrée et perd le brouillon.

## Ce qu'il faut faire

Distinguer erreur initiale et échec de rafraîchissement comme dans `CocktailForm`. Conserver l’éditeur monté avec les données de la même carte et une alerte traduite proposant de relire. Distinguer une carte absente d’une panne transitoire.

## Critères d'acceptation

- [ ] Le texte non enregistré survit à la panne puis à la reprise dans les deux éditeurs, sans envoi implicite.
- [ ] Aucune seconde suppression ni remise à zéro de la file. Un nouvel identifiant ne récupère pas le brouillon précédent.
- [ ] Sans données, une erreur récupérable permet une nouvelle lecture. Une carte absente est signalée clairement.

## Tests à ajouter ou adapter

Faire échouer la relecture avec un 429, trois 500, puis trois coupures. Comparer avec un 500 suivi d’un succès et une pause hors ligne. Contrôler les corps envoyés, le champ après reprise, le 404 et le changement de carte. Rejouer le retrait au navigateur.

## Points d'attention

Conserver les protections de la file de mutations. C-76 traite le conflit entre clients, V6 la sortie volontaire.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V4, S2).
