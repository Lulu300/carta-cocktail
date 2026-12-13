---
id: C-73
title: "Prévenir l’export d’une recette impossible à relire sans réparation"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [C-72]
touches: [backend/src/routes/cocktails.ts, backend/src/routes/public.ts, backend/src/services/cocktail/cocktailExport.ts, backend/src/validation/cocktailImport.ts, frontend/src/components/ui/ExportCocktailButton.tsx, backend/src/i18n/, frontend/src/i18n/locales/admin/, frontend/src/i18n/locales/public/]
sources: ["11-fiabilite.md §Q4"]
branch:
pr:
---

## Contexte

Les bases anciennes peuvent conserver une ligne dont la source a été supprimée.

## Problème constaté

Le JSON exporté contient alors un nom de source vide, refusé par l’aperçu du même fichier.

## Ce qu'il faut faire

Signaler précisément les lignes à réparer avant l’export ou guider leur résolution dès la lecture. Ne jamais inventer la source. Vérifier le contrat des deux routes d’export.

## Critères d'acceptation

- [ ] Un administrateur comprend quelle ligne bloque la réutilisation et comment la réparer.
- [ ] Une recette réparée peut être exportée puis relue sans changement. Les notes privées restent privées.

## Tests à ajouter ou adapter

Créer une ligne orpheline historique dans la base de test. Vérifier l’avertissement et l’aller-retour après correction. Tester le chemin public sans les champs privés.

## Points d'attention

Conserver les règles de disponibilité des lignes orphelines. Documenter tout changement observable du contrat.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
