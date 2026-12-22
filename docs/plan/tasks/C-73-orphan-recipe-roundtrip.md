---
id: C-73
title: "Prévenir l’export d’une recette impossible à relire sans réparation"
phase: C
lane: backend
criticite: moyenne
effort: M
status: in-progress
owner: agent
depends_on: [C-72]
touches: [backend/src/routes/cocktails.ts, backend/src/routes/public.ts, backend/src/services/cocktail/cocktailExport.ts, backend/src/validation/cocktailImport.ts, frontend/src/components/ui/ExportCocktailButton.tsx, backend/src/i18n/, frontend/src/i18n/locales/admin/, frontend/src/i18n/locales/public/, backend/src/validation/errors.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/services/api.ts, frontend/src/hooks/useExportFailure.tsx, frontend/src/components/admin/cocktails/MissingSourcesList.tsx, frontend/src/pages/admin/CocktailsPage.tsx, frontend/src/utils/validationMessage.ts, docs/agents/backend.md, docs/plan/tasks/C-84-export-legacy-values.md, docs/plan/tasks/E-81-import-quantity-number-format.md]
sources: ["11-fiabilite.md §Q4"]
branch: feature/C-73-orphan-recipe-roundtrip
pr: 374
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
- 2026-12-22 — Choix retenu : prévenir avant l’export. Les trois routes (`GET /api/cocktails/:id/export`, `POST /api/cocktails/export`, `GET /api/public/cocktails/:id/export`) répondent 409 quand une ligne n’a plus de source. L’administrateur reçoit dans `details` chaque recette et chaque ligne à réparer. Un invité reçoit un message neutre, sans `details`. Un cocktail hors carte publique reste un 404 pour lui. Un lot est refusé en entier avec toutes les recettes à réparer, comme il l’était déjà pour un identifiant inconnu.
- 2026-12-22 — Une boîte de dialogue nomme les lignes avec le numéro affiché dans le formulaire et ouvre la recette. Pour un fichier exporté par une version antérieure, l’aperçu indique désormais « Ligne 2, Source : obligatoire » au lieu d’une erreur générique. Aucune source n’est inventée, aucun schéma de base ne change et le calcul de disponibilité est intact.
- 2026-12-22 — Contrat : `sourceDetail` ne peut plus être vide dans un export et le schéma `MissingExportSources` décrit les détails du 409. Extensions de `touches` : ce schéma dans la réponse d’erreur documentée, les types régénérés, la lecture du 409 par le client, le dialogue partagé par l’export simple et le ZIP, le libellé du champ `sourceName` et la note du guide backend.
- 2026-12-22 — Hors périmètre : [C-84](C-84-export-legacy-values.md) pour deux autres valeurs anciennes refusées à la relecture, [E-81](E-81-import-quantity-number-format.md) pour le format d’une quantité dans l’assistant d’import.
- Notes de version : l’export JSON d’une recette dont une ligne a perdu sa source répond 409 au lieu de produire un fichier illisible. Les clients de l’API doivent réparer la recette. Aucune action de mise à niveau, pas de `breaking: true`.
