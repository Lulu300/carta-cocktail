---
id: E-119
title: "Rechercher sans accents et trier selon les noms affichés"
phase: E
lane: frontend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [C-105]
touches: [frontend/src/utils/cocktailSearch.ts, frontend/src/hooks/useSort.ts, frontend/src/pages/admin/CategoriesPage.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/MenusPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/components/admin/bottles/useBottleFilters.ts, frontend/src/components/ui/CategoryFilterInput.tsx, frontend/src/components/ui/LocationAutocomplete.tsx, frontend/src/components/ui/MultiSelectDropdown.tsx]
sources: ["14-audit.md §S4"]
branch:
pr:
---

## Contexte

La recherche des cocktails ignore déjà les accents. D’autres listes administratives utilisent le texte brut ou la langue du navigateur.

## Problème constaté

Une recherche de « creme » peut manquer « Crème ». Le tri des noms affichés en anglais peut rester celui des noms stockés.

## Ce qu'il faut faire

Réutiliser la normalisation existante pour les filtres et choix administratifs. Comparer les noms tels qu’affichés dans la langue active. Vérifier l’accord avec la sélection exportée de C-105.

## Critères d'acceptation

- [ ] Les graphies accentuées et décomposées donnent les mêmes résultats dans les listes et leurs sélecteurs.
- [ ] Deux traductions dont l’ordre s’inverse sont triées correctement dès le changement de langue. Le fichier exporté conserve la sélection.

## Tests à ajouter ou adapter

Tester recherche partielle et vide, accents, casse, changement FR/EN avec navigateur dans une autre langue, tri ascendant et descendant, valeurs absentes et ordre numérique.

## Points d'attention

La recherche ne change ni les valeurs persistées ni l’unicité ni les règles de résolution d’import.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (S4).
