---
id: E-116
title: "Nommer les recettes écartées dans une archive partiellement lisible"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: []
touches: [frontend/src/components/import/ImportStepUpload.tsx, frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, frontend/src/i18n/locales/admin/]
sources: ["14-audit.md §V8"]
branch:
pr:
---

## Contexte

L’assistant lit les fichiers JSON d’une archive avant validation des recettes par l’API.

## Problème constaté

Si au moins un fichier est reconnu, les autres JSON invalides disparaissent du bilan sans explication.

## Ce qu'il faut faire

Conserver le nom de chaque entrée écartée et annoncer les nombres acceptés et écartés avant de continuer. Utiliser une alerte traduite lisible sur petit écran.

## Critères d'acceptation

- [ ] Une archive mixte laisse importer les recettes valides en identifiant les fichiers ignorés.
- [ ] Les erreurs globales restent distinctes et le changement de fichier efface le précédent bilan.

## Tests à ajouter ou adapter

Tester JSON malformé, structure non reconnue, archive mixte avec sous-dossier, aucun JSON, tous invalides, nouveau fichier valide et nom long en français et anglais.

## Points d'attention

Ne pas afficher les contenus fautifs ni modifier la validation serveur. Garder JSZip chargé à la demande.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V8).
