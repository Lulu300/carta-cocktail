---
id: C-71
title: "Préserver les bouteilles homonymes lors de l’import d’une recette"
phase: C
lane: backend
criticite: haute
effort: M
status: todo
owner: agent
depends_on: [D-54]
touches: [backend/src/routes/cocktails.ts, backend/src/validation/cocktailImport.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/services/cocktail/importReferences.ts, frontend/src/components/import/, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, backend/src/i18n/, frontend/src/i18n/locales/admin/, e2e/tests/recipe-import.spec.ts]
sources: ["11-fiabilite.md §Q3"]
branch:
pr:
---

## Contexte

Une recette contient deux bouteilles Maison, l’une dans Rhum et l’autre dans Sirop. Le fichier exporté conserve cette distinction.

## Problème constaté

La clé par nom fusionne les occurrences et la confirmation peut renvoyer 201 avec les deux lignes liées à la première bouteille.

## Ce qu'il faut faire

Utiliser la catégorie pour distinguer les références et détecter les ambiguïtés résiduelles à l’aperçu et à la confirmation. Permettre un choix explicite par occurrence ou refuser clairement une résolution ambiguë. Garder la lecture du format v1.

## Critères d'acceptation

- [ ] Le cycle export, aperçu, confirmation et relecture préserve les deux stocks distincts.
- [ ] Deux usages volontaires de la même bouteille restent possibles. Deux préférences ne produisent pas de doublon silencieux.
- [ ] Une confirmation ambiguë ne crée aucune recette partielle.

## Tests à ajouter ou adapter

Tester deux catégories, une même catégorie avec homonymes, des variantes de casse et deux préférées. Comparer les identifiants relus depuis l’API. En E2E, accepter les correspondances proposées uniquement si elles sont non ambiguës.

## Points d'attention

Les identifiants internes ne sont pas portables entre bases. Séparer une éventuelle évolution du format d’export. Régénérer les types à partir des schémas.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
