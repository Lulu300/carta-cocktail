---
id: E-72
title: "Des suppressions qui disent ce qu'elles font"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [E-66, E-67, E-70, E-71]
touches: [backend/src/services/deletionService.ts, backend/src/validation/common.ts, backend/src/routes/bottles.ts, backend/src/routes/cocktails.ts, backend/src/routes/bottles.test.ts, backend/src/routes/categories.test.ts, backend/src/routes/cocktails.test.ts, backend/src/routes/ingredients.test.ts, backend/src/routes/responseContracts.test.ts, backend/AGENTS.md, frontend/src/types/generated.ts, frontend/src/services/api.ts, frontend/src/queries/deletionImpact.ts, frontend/src/queries/deletionImpact.test.ts, frontend/src/queries/crud.test.tsx, frontend/src/contexts/ConfirmContext.tsx, frontend/src/components/ui/classNames.ts, frontend/src/components/admin/useConfirmDelete.ts, frontend/src/components/admin/useForcedDelete.tsx, frontend/src/components/admin/useForcedDelete.test.tsx, frontend/src/components/admin/DeletionImpactList.tsx, frontend/src/components/admin/categories/CategoryTypesManager.tsx, frontend/src/components/admin/menus/MenuSectionsManager.tsx, frontend/src/components/admin/menus/MenuSectionsManager.test.tsx, frontend/src/components/admin/units/UnitUsageDialog.tsx, frontend/src/pages/admin/, frontend/src/i18n/, frontend/src/test/msw/]
sources: []
branch: fix/E-72-explicit-deletions
pr: 335
---

## Contexte

L'audit d'ergonomie fonctionnelle du 2026-12-01 (38 constats U1 à U38, regroupés en six tâches T1 à T6) a relevé que les suppressions ne disent ni ce qu'elles suppriment, ni ce qu'elles emportent avec elles. Cette tâche est le groupe **T4**, « Suppressions qui disent ce qu'elles font » : constats **U11, U12 et U13** de la section B.

Elle vient en dernier, après E-65 à E-71, dont elle touche une ligne des pages de liste. Elle réutilise ce qu'E-67 (U14) a ajouté pour les unités : la liste des recettes en liens vers leur éditeur (`UnitUsageDialog`), et les liens de `bottleLinks.ts` (E-70).

## Problème constaté

- **U11** : « Supprimer cette catégorie ? », « Supprimer ce cocktail ? », « Supprimer cette carte ? » : après un clic sur la mauvaise ligne, rien ne le dit, et le dialogue cache la ligne cliquée. Seules les sections de carte nommaient l'élément.
- **U12** : supprimer une bouteille ou un cocktail le retire des cartes, publiées comprises, sans un mot. Supprimer Campari le retire de la carte des apéritifs, et la liste d'impact n'en parle pas ; supprimer un cocktail ne montre aucun impact (`menuBottle.deleteMany` silencieux dans `deletionService.ts`, `DELETE /api/cocktails/:id` qui ne répond qu'un message).
- **U13** : annuler une suppression forcée affiche un toast d'erreur rouge « Impossible de supprimer… », comme si quelque chose avait échoué, et le message colle deux phrases sans point : « …recettes de cocktails Utilisé par ces cocktails : … ».

## Ce qu'il faut faire

1. U11 : chaque confirmation nomme l'élément, dans le mécanisme commun (`useConfirmDelete`), pas page par page.
2. U12 : `DeletionImpact` liste les cartes que la suppression change ; la confirmation d'une bouteille ou d'un cocktail les nomme avant de supprimer, et la suppression forcée aussi.
3. U13 : une annulation n'est pas une erreur ; le message d'une suppression refusée finit ses phrases.

## Critères d'acceptation

- [x] U11 : `useConfirmDelete({ kind, name })` pose la question de chaque type d'élément, traduite en en et en fr : « Supprimer le cocktail « Negroni » ? », « Supprimer la bouteille « Absolut » ? », « Supprimer l'unité « Centilitre » ? »… Catégories, types, bouteilles, ingrédients, unités, cocktails, cartes et sections passent par là ; la section garde sa conséquence (« Ses cocktails passent dans « Sans section ». »).
- [x] U11 : le dialogue de la suppression forcée nomme aussi l'élément : « Supprimer « Vodka » quand même ? ».
- [x] U12 : `DeletionImpact` gagne `menus` (`id`, `name`, `isPublic`, triées par nom) : les cartes d'une bouteille, d'un cocktail, ou des bouteilles d'une catégorie. Elles ne bloquent jamais une suppression.
- [x] U12 : `GET /api/bottles/:id/deletion-impact` et `GET /api/cocktails/:id/deletion-impact` disent ce que la suppression changerait, sans rien supprimer (404 pour un id inconnu) ; `DELETE /api/cocktails/:id` répond `DeletionResponse`, avec les cartes quittées.
- [x] U12 : la confirmation d'une bouteille ou d'un cocktail lit ses cartes et les nomme : « Il sera retiré de 2 cartes : Carte d'hiver (publiée), Apéro terrasse. », « Elle sera retirée d'une carte : … » (genre et pluriel en fr, pluriel en en). Si la lecture échoue, l'erreur s'affiche et rien n'est demandé ni supprimé.
- [x] U12 : la suppression forcée liste les cartes modifiées (« 2 cartes modifiées : », « (publiée) »), et chaque recette et bouteille de la liste est un lien vers son éditeur (`bottleEditPath`), comme la liste des recettes d'une unité ; suivre un lien annule la suppression.
- [x] U13 : annuler une suppression forcée affiche un toast neutre (info) : « Rien n'a été supprimé. Utilisé par ces cocktails : Mojito. », plus aucune erreur.
- [x] U13 : le message d'une suppression refusée finit chaque phrase : « Impossible de supprimer : cet élément est utilisé par des recettes de cocktails. Utilisé par ces cocktails : Mojito. ».
- [x] Contrats zod, types générés, document OpenAPI à jour ; l'instantané MCP ne change pas (aucun outil ne supprime, aucun ne lit l'impact).
- [x] Pas de régression des suppressions forcées : catégories, ingrédients, bouteilles, et refus des unités utilisées.

## Tests à ajouter ou adapter

- Backend : `bottles.test.ts` (cartes dans l'impact d'une suppression simple et du 409, aperçu sans suppression, 404), `cocktails.test.ts` (cartes quittées, aperçu, 404), `categories.test.ts` (cartes des bouteilles d'une catégorie), `ingredients.test.ts`, `responseContracts.test.ts` (`DeletionImpact`, `DeletionResponse` du cocktail).
- Frontend : `deletionImpact.test.ts` (cartes, ponctuation, annulation), `useForcedDelete.test.tsx` (titre nommé, cartes, liens qui annulent, toast neutre), `crud.test.tsx`, `bundles.test.ts` (gabarits de clés), et les pages : `BottlesPage` (question nommée, cartes en en et en fr, lecture en échec, annulation neutre), `CocktailsPage` (question nommée, cartes en en et en fr), `CategoriesPage` (catégorie, type, cartes de la suppression forcée, annulation neutre), `IngredientsPage`, `UnitsPage`, `MenusPage`, `MenuSectionsManager`, `MenuBottleEditPage`.

## Points d'attention

- **Lecture avant la question** : seuls les bouteilles et les cocktails sont dans des cartes. Leur confirmation lit l'aperçu de la suppression avant de s'ouvrir ; les autres éléments n'ont rien à lire. Une catégorie qui contient des bouteilles est toujours refusée par un 409 : ses cartes viennent dans la liste de la suppression forcée.
- **Bouteille utilisée par une recette** : la première question nomme ses cartes, puis le 409 ouvre la suppression forcée, qui liste les recettes et de nouveau les cartes. L'aperçu renvoie déjà les recettes, mais la suppression forcée garde sa case à cocher et son propre dialogue.
- **Bouteilles favorites** : une bouteille qui n'est que favorite d'une recette n'est pas « utilisée » (la ligne de catégorie reste valable) ; l'impact ne la nomme pas, comme avant.
- **Liens dans le dialogue** : `useCancelConfirm` (`ConfirmContext`) annule la question quand l'admin suit un lien de la liste ; l'annulation affiche le toast neutre, rien n'est supprimé.
- `textLinkClasses` (`components/ui/classNames.ts`) remplace les classes recopiées du lien de `UnitUsageDialog` et de la colonne « Utilisation » des unités.

## Journal

- 2026-12-01 : tâche créée à partir de l'audit d'ergonomie du jour (groupe T4, constats U11 à U13).
- 2026-12-01 : faite. Backend : `menus` dans `DeletionImpact`, aperçus `GET …/deletion-impact` des bouteilles et des cocktails, `DELETE /api/cocktails/:id` en `DeletionResponse`. Frontend : `useConfirmDelete({ kind, name })` sur toutes les pages, cartes nommées avant la suppression d'une bouteille ou d'un cocktail, cartes et liens dans la suppression forcée, toast neutre à l'annulation, phrases terminées. Vérifié par les tests, lint, `tsc`, format et `bundle-budget.mjs` (137,91 kB) ; pas de vérification dans un navigateur.
- Notes de version : correction visible, `breaking: false`, aucune action requise. Chaque confirmation de suppression nomme l'élément ; supprimer une bouteille ou un cocktail dit de quelles cartes il sera retiré, publiées comprises ; annuler une suppression forcée n'affiche plus d'erreur. API : `DeletionImpact` ajoute `menus`, `DELETE /api/cocktails/:id` répond `DeletionResponse` (champs ajoutés), nouvelles routes `GET /api/bottles/:id/deletion-impact` et `GET /api/cocktails/:id/deletion-impact`.
