---
id: C-73
title: "Prévenir l’export d’une recette impossible à relire sans réparation"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [C-72]
touches: [backend/src/routes/cocktails.ts, backend/src/routes/public.ts, backend/src/services/cocktail/cocktailExport.ts, backend/src/validation/cocktailImport.ts, frontend/src/components/ui/ExportCocktailButton.tsx, backend/src/i18n/, frontend/src/i18n/locales/admin/, frontend/src/i18n/locales/public/, backend/src/validation/errors.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/services/api.ts, frontend/src/hooks/useExportFailure.tsx, frontend/src/components/admin/cocktails/MissingSourcesList.tsx, frontend/src/components/admin/cocktails/IngredientRowFields.tsx, frontend/src/components/admin/cocktails/cocktailFormSchema.ts, frontend/src/pages/admin/CocktailsPage.tsx, frontend/src/utils/validationMessage.ts, docs/agents/backend.md, docs/plan/tasks/C-84-export-legacy-values.md, docs/plan/tasks/E-81-import-quantity-number-format.md]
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

- [x] Un administrateur comprend quelle ligne bloque la réutilisation et comment la réparer.
- [x] Une recette réparée peut être exportée puis relue sans changement. Les notes privées restent privées.

## Tests à ajouter ou adapter

Créer une ligne orpheline historique dans la base de test. Vérifier l’avertissement et l’aller-retour après correction. Tester le chemin public sans les champs privés.

## Points d'attention

Conserver les règles de disponibilité des lignes orphelines. Documenter tout changement observable du contrat.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — Choix retenu : prévenir avant l’export. Les trois routes (`GET /api/cocktails/:id/export`, `POST /api/cocktails/export`, `GET /api/public/cocktails/:id/export`) répondent 409 quand une ligne n’a pas de source utilisable. L’administrateur reçoit dans `details` chaque recette et chaque ligne à réparer. Un invité reçoit un message neutre, sans `details`. Un cocktail hors carte publique reste un 404 pour lui. Une requête par lot est refusée en entier avec toutes ses recettes à réparer, comme elle l’était déjà pour un identifiant inconnu. Au-delà de 500 recettes, le ZIP envoie plusieurs requêtes et s’arrête à la première refusée : les recettes des lots suivants ne sont signalées qu’à l’essai suivant.
- 2026-12-22 — Une boîte de dialogue nomme les lignes et ouvre la recette. Leur numéro suit l’ordre des lignes du formulaire, qui n’affiche pas de numéros. Pour un fichier exporté par une version antérieure, l’aperçu indique désormais « Ligne 2, Source : obligatoire » au lieu d’une erreur générique. Aucune source n’est inventée, aucun schéma de base ne change et le calcul de disponibilité est intact.
- 2026-12-22 — Contrat : `sourceDetail` ne peut plus être vide dans un export et le schéma `MissingExportSources` décrit les détails du 409. Extensions de `touches` : ce schéma dans la réponse d’erreur documentée, les types régénérés, la lecture du 409 par le client, le dialogue partagé par l’export simple et le ZIP, le libellé du champ `sourceName` et la note du guide backend.
- 2026-12-22 — Hors périmètre : [C-84](C-84-export-legacy-values.md) pour deux autres valeurs anciennes refusées à la relecture, [E-81](E-81-import-quantity-number-format.md) pour le format d’une quantité dans l’assistant d’import.
- 2026-12-22 — Relecture de 5f14f91 : changements demandés. Pour une ligne d’un type de source inconnu (`GARNISH`), le dialogue menait à un formulaire qui plantait (`sourceOptions(...).map` sur `undefined`). Le défaut existait avant C-73, mais il empêchait la réparation annoncée. `touches` s’étend donc à `IngredientRowFields.tsx` et `cocktailFormSchema.ts`.
- 2026-12-22 — Le formulaire s’ouvre et affiche « Source inconnue (GARNISH) » avec la quantité et l’unité. L’administrateur choisit une source puis l’élément, ou retire la ligne. Rien n’est présélectionné, et l’enregistrement est bloqué avec un message tant que la ligne reste telle quelle, car l’API refuse ce type. Les quatre tests de formulaire ajoutés d’abord échouaient sur ce `TypeError` et passent après la correction. Disponibilité et message neutre de l’invité vérifiés pour ce type.
- 2026-12-22 — Autres remarques traitées : les textes disent « introuvable » et non plus « supprimé », car une source absente n’a pas forcément été supprimée. `describeSource` décide seule si une ligne a une source, sans `hasSource`.
- 2026-12-22 — Relecture de `a882b5de` : accord sur le fond, validation intégrée à faire. Le commentaire de `hasDefect` mentionne désormais les types de source inconnus.
- 2026-12-22 — Intégration de `develop` à `f624fbc1` par le commit de fusion `96c3b3e5`. Un seul conflit, dans le contrôle d’accessibilité de `CocktailPublicPage.test.tsx` : il garde les fournisseurs de dialogue et de notification de C-73 et l’attente des unités partagées de E-77. Dans `api.ts`, la lecture du 409 et l’annulation de la requête d’unités coexistent.
- 2026-12-22 — Parcours navigateur temporaire réussi sur `14bc9c4b`, pile isolée, Chromium en français à 375 px. Il couvre le refus neutre pour l’invité, le dialogue, la réparation d’une catégorie absente, l’export avec notes privées pour l’administrateur et sans elles pour l’invité, puis l’import et un second export identique. Une ligne `GARNISH` est corrigée dans un essai et retirée dans un autre, et la recette s’exporte ensuite. Un ancien fichier sans source affiche « Ligne 2, Source : obligatoire ». Limites : l’export ZIP et la relecture après réparation d’un type inconnu sont couverts par les tests de composants et de routes seulement. Le parcours n’est pas ajouté à la suite courante, proche du quota décrit dans [D-68](D-68-playwright-api-rate-limit.md).
- 2026-12-22 — La vérification ciblée passe sur `14bc9c4b`. La suite Playwright envoie 569 requêtes API hors santé en 38 s, soit une marge de 31 sur le quota inchangé de 600, sans réponse 429. Chargement initial public de 138,53 ko gzip pour un budget de 140 ko. Le résultat de la vérification complète figure dans la PR pour la tête relue.
- Notes de version : l’export JSON d’une recette dont une ligne n’a pas de source utilisable répond 409 au lieu de produire un fichier illisible. Les clients de l’API doivent réparer la recette. Aucune action de mise à niveau, pas de `breaking: true`.
