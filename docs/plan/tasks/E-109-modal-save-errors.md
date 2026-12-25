---
id: E-109
title: "Montrer le refus d’enregistrement dans le dialogue actif"
phase: E
lane: frontend
criticite: haute
effort: M
status: todo
owner: agent
depends_on: []
touches: [frontend/src/queries/crud.ts, frontend/src/components/admin/useForcedDelete.tsx, frontend/src/components/admin/FormError.tsx, frontend/src/components/admin/bottles/BottleFormModal.tsx, frontend/src/components/admin/categories/CategoryFormModal.tsx, frontend/src/components/admin/categories/CategoryTypesManager.tsx, frontend/src/components/admin/categories/useCategoryTypeForm.ts, frontend/src/components/admin/menus/MenuSectionsManager.tsx, frontend/src/components/admin/menus/useMenuMutation.ts, frontend/src/components/admin/menus/useMenuSections.ts, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/pages/admin/CategoriesPage.tsx, frontend/src/pages/admin/MenusPage.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/i18n/locales/admin/, e2e/tests/modal-errors.spec.ts]
sources: ["14-audit.md §V2", "14-audit.md §S7"]
branch:
pr:
---

## Contexte

Les dialogues natifs rendent inerte le message global de `useEntityMutation` ou de `useMenuMutation`.

## Problème constaté

Après un 409 simulé sur une carte ou une bouteille, le message disparaît sous le dialogue sur petit écran et reste inaccessible au clavier. Cliquer sur sa croix visible peut fermer le formulaire et perdre la saisie.

## Ce qu'il faut faire

Afficher une alerte traduite dans le dialogue concerné en réutilisant le détail du refus. Examiner aussi catégories, types, sections, ingrédients et unités. Isoler la remontée d’erreur dans l’administration et éviter la double annonce.

## Critères d'acceptation

- [ ] Après refus, saisie et focus restent dans la fenêtre. L’alerte est lisible, exposée à l’accessibilité et persiste assez pour corriger.
- [ ] Acquitter le message ne ferme pas la fenêtre. La correction réussie ou la réouverture efface l’ancienne erreur.
- [ ] Les mutations hors dialogue gardent leur retour et les invalidations sont conservées.

## Tests à ajouter ou adapter

Tester les autres formulaires par composant en français et anglais. Dans Playwright, provoquer un conflit de slug et un refus bouteille, tester clavier, clic et arbre accessible à 320 × 568, 375 × 667 et sur grand écran. Rejouer sur les trois moteurs disponibles.

## Points d'attention

Le double de `showModal` ne reproduit pas l’inertie. Ne pas jouer sur le z-index. Éviter tout ajout au chargement invité avant E-108.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V2, S7).
