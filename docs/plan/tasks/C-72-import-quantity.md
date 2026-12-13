---
id: C-72
title: "Empêcher la confirmation de quantités négatives dans une recette"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [C-71]
touches: [backend/src/routes/cocktails.ts, backend/src/validation/cocktailImport.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/services/cocktail/importReferences.ts, frontend/src/components/import/, backend/src/i18n/, frontend/src/i18n/locales/admin/, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts]
sources: ["11-fiabilite.md §Q4"]
branch:
pr:
---

## Contexte

Des fichiers historiques peuvent contenir des mesures que le formulaire actuel ne sait plus enregistrer.

## Problème constaté

La confirmation a accepté une quantité de −1. Une édition complète de cette recette a ensuite échoué sans changement des lignes.

## Ce qu'il faut faire

Laisser la lecture des anciens fichiers possible. Repérer la ligne à corriger et empêcher sa confirmation tant que la quantité est négative. Appliquer le contrôle côté serveur même si l’aperçu est omis.

## Critères d'acceptation

- [ ] Une valeur négative est identifiée à l’aperçu et ne peut pas être écrite.
- [ ] Une correction positive permet import puis édition. Le traitement historique de zéro est conservé.

## Tests à ajouter ou adapter

Tester −1, zéro et une fraction positive. Vérifier les lignes persistées et l’absence de création d’entités lors du refus.

## Points d'attention

Conserver les décisions de C-21 et les formats historiques. Éviter de durcir indistinctement tous les champs.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
