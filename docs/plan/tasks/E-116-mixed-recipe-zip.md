---
id: E-116
title: "Nommer les recettes écartées dans une archive partiellement lisible"
phase: E
lane: frontend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: []
touches: [frontend/src/components/import/ImportStepUpload.tsx, frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, frontend/src/components/import/ImportCocktailWizard.skipped.test.tsx, frontend/src/i18n/locales/admin/]
sources: ["14-audit.md §V8"]
branch: fix/E-116-recipe-import-skipped-files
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
- 2026-12-31 — Départ de `cf09c220`. Le propriétaire a autorisé ce jour l’essai 3/3, le dernier, pour ce changement à faible risque limité à un bilan affiché. Des contrôles précis y remplacent seulement le passage réel de `verify --targeted`. Les deux simulations, le complet sur la tête finale, la CI, les seuils et la relecture indépendante restent obligatoires. Arrêt pour requalification si la correction touche au choix des fichiers lus, à `parseRecipe`, aux blocages, au remplacement de la sélection, au réducteur, à un composant partagé ou à un contrat.
- 2026-12-31 — Contrôles précis retenus avant de modifier le code : tests de l’assistant de recettes, de l’étape de dépôt, de l’abandon, du réducteur et des traductions, avec un seul worker, puis types, lint, format, plan, liens, diff, les deux simulations et un passage Chromium à 375 px sur API simulée. Les nouveaux cas vont dans `ImportCocktailWizard.skipped.test.tsx`, ajouté à `touches`, car les fichiers de test existants remplacent JSZip et ces cas demandent de vraies archives.
