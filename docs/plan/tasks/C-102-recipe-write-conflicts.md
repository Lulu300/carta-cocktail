---
id: C-102
title: "Refuser le remplacement concurrent d’une recette périmée"
phase: C
lane: backend
criticite: moyenne
effort: L
status: in-progress
owner: agent
depends_on: [C-76, E-108]
touches: [backend/src/routes/cocktails.ts, backend/src/routes/bottles.ts, backend/src/routes/categories.ts, backend/src/routes/ingredients.ts, backend/src/routes/menus.ts, backend/src/validation/cocktails.ts, backend/src/validation/recipeVersion.ts, backend/src/services/rowVersion.ts, backend/src/services/compositionVersion.ts, backend/src/services/menuComposition.ts, backend/src/services/cocktail/cocktailService.ts, backend/src/services/cocktail/cocktailImage.ts, backend/src/services/cocktail/recipeVersion.ts, backend/src/services/recipeDefectsService.ts, backend/src/services/deletionService.ts, backend/src/openapi/jsonSchemas.ts, backend/src/test/, backend/prisma/schema.prisma, backend/prisma/migrations/, backend/src/contracts/frontendTypes.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, backend/src/i18n/, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/services/api.ts, frontend/src/services/importErrors.ts, frontend/src/queries/bottles.ts, frontend/src/queries/cocktails.ts, frontend/src/queries/invalidate.ts, frontend/src/components/admin/cocktails/CocktailForm.tsx, frontend/src/components/admin/cocktails/CocktailEditor.tsx, frontend/src/components/admin/cocktails/RecipeConflictAlert.tsx, frontend/src/components/admin/cocktails/IngredientRowFields.tsx, frontend/src/utils/heldEnter.ts, frontend/src/components/admin/cocktails/cocktailFormSchema.ts, frontend/src/components/admin/cocktails/recipeConflict.ts, frontend/src/i18n/locales/admin/, frontend/src/test/factories.ts, e2e/tests/recipe-conflict.spec.ts, e2e/support/labels.ts, e2e/support/api.ts, e2e/playwright.config.ts, e2e/support/stack.test.mjs, scripts/test-stack/README.md, docs/operations.md, docs/agents/backend.md]
sources: ["14-audit.md §S3", "14-audit.md §BE-11", "14-audit.md §Accords"]
branch: feature/C-102-recipe-write-conflicts
pr:
---

## Contexte

Le propriétaire étend le principe de C-76 au remplacement d’une recette, y compris par API ou MCP.

## Problème constaté

Deux éditeurs peuvent repartir de la même lecture et le dernier remplacer les lignes du premier. Le contrôle de défauts existants lit en dehors de la transaction.

## Ce qu'il faut faire

Réutiliser le mécanisme de version retenu pour les cartes. Fournir et exiger la version lue, contrôler puis écrire atomiquement, y compris les validations de défauts et de préférences. Recenser les modifications indirectes des lignes. En cas de conflit, conserver la saisie, montrer la dernière version et proposer une reprise explicite.

## Critères d'acceptation

- [ ] Une écriture sans version ou périmée est refusée avec un message traduit, sans mutation partielle. Deux remplacements simultanés ont un seul gagnant.
- [ ] Un brouillon ne reprend pas silencieusement une version plus récente. La reprise requiert un choix et ne perd aucune modification enregistrée.
- [ ] Contrats générés, OpenAPI, MCP et documentation concordent. La PR détaille les actions de mise à jour et la rupture de contrat.

## Tests à ajouter ou adapter

Croiser deux onglets puis API et MCP, dans les deux ordres, sans version puis avec version périmée. Vérifier aussi modification indirecte, défaut préexistant ou ajouté, 400/404, nouvel essai et migration si nécessaire.

## Points d'attention

Ne pas étendre le contrat à toute écriture ciblée. Appliquer les règles `breaking: true`, « Required actions » et « Notes de version ». Si le travail dépasse trois jours, séparer la prise en charge compatible de l’exigence finale, sans casser l’éditeur intermédiaire.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (S3, BE-11, Accords).
- 2026-12-31 — Activation sur `491408ab` (#518), après contrôle par la coordination des prérequis, des points d’attention et des PR ouvertes. C-102 a seule le schéma Prisma. Travail local uniquement, sans pile, navigateur ni publication.
- 2026-12-31 — **Mécanisme.** `Cocktail.recipeVersion`, texte opaque et aléatoire, repris de C-76 et envoyé dans le corps, car les clients MCP ne transmettent pas d’en-tête. Le contrôle et le changement de version tiennent dans une seule instruction, partagée avec les cartes (`services/rowVersion.ts`). Elle est la première de la transaction. Les contrôles de défauts et de préférences lisent ensuite dans cette même transaction. La version couvre tout ce que `PUT /api/cocktails/{id}` écrit, sauf la photo, qui a sa propre route.
- 2026-12-31 — **Contrat.** Une liste, même vide, exige la version : 400 `recipeVersionMissing` ou 409 `recipeVersionStale`, traduits. Un cocktail inconnu répond toujours 404. Sans liste, aucune version n’est demandée ni répondue, et elle ne change que si une valeur change. Une version envoyée sans liste est contrôlée. L’éditeur et l’exigence sont livrés ensemble : aucune étape intermédiaire ne casse l’admin.
- 2026-12-31 — **Écritures recensées.**

  | Écriture | Effet sur la version |
  | --- | --- |
  | Création, import | Nouvelle version aléatoire |
  | `PUT` avec une liste, ou avec une version | Version exigée ou contrôlée, puis renouvelée |
  | `PUT` sans liste ni version | Renouvelée si une valeur change |
  | Suppression d’une bouteille, d’une catégorie ou d’un ingrédient | Renouvelée pour chaque recette qui perd une ligne ou une préférence. Réponse `recipes` |
  | Photo | Inchangée, et absente de la réponse |
  | Restauration d’une sauvegarde | Version de la sauvegarde, ou valeur donnée par la migration si elle est plus ancienne |

  La règle de refus des suppressions et `impact` ne changent pas.
- 2026-12-31 — **Éditeur.** Le brouillon garde la version dont il vient. Une recette plus récente n’entre sans question que si elle ne contient rien d’inconnu de l’admin : formulaire intact, même contenu que le brouillon ou que la lecture d’origine, ou enregistrement dont la réponse s’est perdue. Sinon, une alerte montre les valeurs enregistrées et demande un choix pour chaque champ changé des deux côtés. Rien n’est envoyé avant un nouveau clic sur « Enregistrer ». Une bouteille supprimée par ce même client fait suivre la version : E-142 n’ajoute aucune confirmation. Les tests de E-142 et E-153 passent sans assertion modifiée.
- 2026-12-31 — **Preuves avant et après.** Sur le code d’origine, 29 des 38 tests backend échouent : deux remplacements partis de la même lecture sont tous deux acceptés, et un défaut réparé revient. Les 20 tests de l’éditeur échouent aussi avant son changement. Tous passent ensuite.
- 2026-12-31 — **Relecture préparatoire du backend.** `updateCocktail` lisait le cocktail avant de revendiquer la version. Deux connexions l’ont reproduit en WAL et en DELETE : la demande échouait avec `SQLITE_BUSY` au lieu du 409, et échouait aussi quand l’autre écriture était annulée. La revendication passe en premier. L’assistant de test à deux connexions est commun avec les cartes.
- 2026-12-31 — **Extensions de `touches`.** `rowVersion` et `compositionVersion` portent le mécanisme commun, `recipeVersion` et `jsonSchemas` la version et ses schémas. Les routes des bouteilles, catégories et ingrédients répondent `recipes`. `cocktailImage`, `menuComposition` et la route des cartes retirent la version de réponses qui ne donnent pas la recette lue. Côté admin, `recipeConflict`, `RecipeConflictAlert` et `cocktailFormSchema` comparent et affichent, `bottles`, `invalidate` et `importErrors` suivent les suppressions et reconnaissent le refus. S’ajoutent les données de test, les libellés e2e et le guide backend. `services/cocktail/includes.ts`, prévu au départ, n’a pas changé et sort de la liste.
- 2026-12-31 — **Reste à faire sur la base de publication.** `verify --full`, couverture, build, pile, migration sur une instance réelle, parcours `recipe-conflict.spec.ts` (écrit et typé, jamais exécuté), contrôle visuel à 375 px et contraste. Les critères restent ouverts jusque-là.
- 2026-12-31 — **Reprise après la relecture du delta, sur `5852d96f`.** Trois défauts de l’éditeur touchent les critères : Entrée maintenue sur l’alerte peut enregistrer, une lecture mélangée peut faire disparaître la question, une version restaurée bloque l’enregistrement. Le parcours e2e dépasse aussi la réserve de requêtes de sa pile. La fiche repasse en cours.
- 2026-12-31 — **Extensions de `touches` pour cette reprise.** `utils/heldEnter.ts` et `IngredientRowFields.tsx` : le mécanisme d’Entrée maintenue de E-153 est extrait pour servir aussi à l’alerte, sans copie. `playwright.config.ts`, `stack.test.mjs` et `scripts/test-stack/README.md` : le parcours rejoint `chromium-menus`, dont il faut adapter la liste attendue et la description. `e2e/support/api.ts` : une lecture par l’API remplace la dernière ouverture de l’éditeur.
- **Notes de version** : `breaking: true`. Remplacer les ingrédients ou les étapes d’un cocktail par l’API ou MCP (`PUT /api/cocktails/{id}`, `update_cocktail`) exige `recipeVersion`, lue avec le cocktail. Les scripts et clients MCP qui le font doivent être adaptés, et les onglets de l’admin rechargés. La suppression d’une bouteille, d’une catégorie ou d’un ingrédient répond en plus `recipes`. Migration automatique qui ajoute une colonne, sans perte. Une recette modifiée ailleurs n’est plus écrasée : l’éditeur garde la saisie, montre ce qui est enregistré et demande quoi garder. Épingler l’image à sa version mineure tant que les clients ne sont pas prêts. Pour revenir en arrière, restaurer la copie faite avant la migration, puis l’ancienne image, qui ignore `recipeVersion`, et reconnecter les clients MCP.
