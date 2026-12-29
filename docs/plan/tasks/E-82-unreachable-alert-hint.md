---
id: E-82
title: "Ne pas annoncer une alerte impossible dans le formulaire de catégorie"
phase: E
lane: frontend
criticite: basse
effort: S
status: review
owner: agent
depends_on: [E-74]
touches: [frontend/src/components/admin/shortages/useStockWording.ts, frontend/src/components/admin/shortages/useStockWording.test.ts, frontend/src/components/admin/categories/CategoryFormModal.tsx, frontend/src/pages/admin/CategoriesPage.test.tsx, frontend/src/i18n/locales/admin/]
sources: ["13-produit.md §Le résumé de pénurie"]
branch: fix/E-82-unreachable-alert-hint
pr:
---

## Contexte

Le formulaire de catégorie explique, avant enregistrement, quand l'alerte de stock se déclenche.

## Problème constaté

Avec un stock souhaité de 1 et un seuil de 0 %, il annonce une alerte quand le stock passe « sous 0 bouteille ». Le stock ne peut pas être négatif : cette alerte ne se déclenche jamais. Constat préexistant, relevé pendant la relecture de E-74.

## Ce qu'il faut faire

Dire en français et en anglais qu'aucune alerte n'est possible avec ce réglage, sans changer la règle serveur.

## Critères d'acceptation

- [ ] Pour un stock souhaité de 1 et un seuil de 0 %, le formulaire n'annonce aucun déclenchement.
- [ ] Un seuil supérieur à 0 % ou un stock souhaité d'au moins 2 garde l'explication actuelle.

## Tests à ajouter ou adapter

Couvrir les deux langues, le cas 1 et 0 %, le cas 2 et 0 % et un stock souhaité de 0.

## Points d'attention

La règle de `GET /api/shortages` reste inchangée.

## Journal

- 2026-12-22 — Créée depuis la relecture indépendante de la PR #376 (E-74).
- 2026-12-29 — Avec une bouteille souhaitée et un seuil de 0 %, même un stock vide atteint le seuil. Le formulaire explique désormais en français et en anglais pourquoi aucune alerte ne se déclenche. La règle de `GET /api/shortages` reste inchangée. Les tests reproduisent le défaut dans les deux textes associés au curseur et couvrent aussi le stock souhaité nul, une bouteille à 1 % et deux ou trois bouteilles à 0 %.
